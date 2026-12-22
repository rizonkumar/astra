import "server-only";

import type { FunctionArgs } from "convex/server";
import { NonRetriableError } from "inngest";

import { inngest } from "@/inngest/client";
import { convex, getInternalKey } from "@/lib/convex-server";
import { redactEnv } from "@/features/env/lib/env-vars";
import { loadProjectEnv } from "@/features/env/server/project-env";
import { redactSecrets } from "@/lib/redact-secrets";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  DEPLOY_TARGETS,
  isFinished,
  netlifyPublishDir,
  type DeployStatus,
} from "../lib/targets";
import { safeHttpUrl } from "../lib/safe-url";
import { collectProjectFiles } from "./collect-files";
import { deployRequested } from "./events";
import { DeployApiError } from "./http";
import { pollDeploy, startDeploy } from "./providers";
import { getDeployToken } from "./tokens";

const POLL_EVERY = "4s";
const MAX_ERROR_CHARS = 300;
/** About 10 minutes of polling before giving up on a build. */
const MAX_POLLS = 150;

type Update = Omit<
  FunctionArgs<typeof api.deployments.updateForServer>,
  "internalKey" | "id"
>;

const update = (id: Id<"deployments">, fields: Update) =>
  convex.mutation(api.deployments.updateForServer, {
    internalKey: getInternalKey(),
    id,
    ...fields,
    // Hosts name these URLs; only http(s) ones are ever shown as links.
    ...("url" in fields && { url: safeHttpUrl(fields.url) }),
    ...("inspectUrl" in fields && {
      inspectUrl: safeHttpUrl(fields.inspectUrl),
    }),
  });

/** A message for the deploy row; host errors are already user-facing. */
const describe = (error: unknown, label: string) => {
  if (error instanceof DeployApiError) {
    if (error.isAuth) {
      return `${label} rejected the token. Replace it in Settings → Providers.`;
    }
    return error.message;
  }
  if (error instanceof Error && error.message) {
    return redactSecrets(error.message).slice(0, MAX_ERROR_CHARS);
  }
  return "The deploy failed. Try again.";
};

/** Host errors that a retry won't fix stop the job at once. */
const rethrow = (error: unknown, label: string): never => {
  if (error instanceof DeployApiError && !error.isTransient) {
    throw new NonRetriableError(describe(error, label));
  }
  throw error;
};

/**
 * Deploys a project: reads its files, uploads them to the host, then polls
 * the host until the deploy is ready or failed, mirroring status, URL and
 * the log tail into the `deployments` row the dialog watches.
 */
export const deployProject = inngest.createFunction(
  {
    id: "deploy-project",
    triggers: [deployRequested],
    retries: 2,
    concurrency: { key: "event.data.projectId", limit: 1 },
    onFailure: async ({ event, error, step }) => {
      const original = event.data.event;
      if (!deployRequested.is(original)) return;
      await step.run("mark-failed", () =>
        update(original.data.deploymentId, {
          status: "error",
          error: redactSecrets(error.message).slice(0, MAX_ERROR_CHARS),
        }),
      );
    },
  },
  async ({ event, step }) => {
    const { deploymentId, projectId, userId, settings, includeEnv } =
      event.data;
    const internalKey = getInternalKey();

    const row = await step.run("load", () =>
      convex.query(api.deployments.getForServer, {
        internalKey,
        id: deploymentId,
      }),
    );
    if (!row) throw new NonRetriableError("This deploy was removed.");
    const target = row.target;
    const label = DEPLOY_TARGETS[target].label;

    const started = await step.run("upload", async () => {
      const token = await getDeployToken(userId, target);
      if (!token) {
        throw new NonRetriableError(
          `Add a ${label} token in Settings → Providers first.`,
        );
      }
      await update(deploymentId, {
        status: "uploading",
        log: "Reading project files…",
      });
      const publishDir =
        target === "netlify" ? netlifyPublishDir(settings) : "";
      const files = await collectProjectFiles(
        projectId,
        internalKey,
        publishDir,
      );
      if (files.length === 0) {
        throw new NonRetriableError(
          publishDir
            ? `No files in ${publishDir}/. Netlify serves files as they are: build the project so ${publishDir}/ is in Flint, or deploy to Vercel, which builds for you.`
            : "This project has no files to deploy.",
        );
      }
      const siteId =
        target === "netlify"
          ? await convex.query(api.deployments.lastSiteForServer, {
              internalKey,
              projectId,
            })
          : null;
      try {
        const result = await startDeploy(fetch, {
          target,
          token,
          name: row.name,
          files,
          settings,
          // Read here, never returned: step results are stored.
          env:
            includeEnv && target === "vercel"
              ? await loadProjectEnv(projectId)
              : undefined,
          siteId,
          // A failed log write must not fail the deploy.
          onLog: (line) =>
            update(deploymentId, { appendLog: line }).catch(() => undefined),
          // Saved at once, so a retry of this step reuses the site.
          onSite: (id) => update(deploymentId, { siteId: id }),
        });
        await update(deploymentId, {
          status: result.status === "queued" ? "building" : result.status,
          providerDeployId: result.providerDeployId,
          url: result.url,
          inspectUrl: result.inspectUrl,
          siteId: result.siteId,
          appendLog: `${label} accepted the deploy. Waiting for it to go live…`,
        });
        return result;
      } catch (error) {
        return rethrow(error, label);
      }
    });

    let last: DeployStatus = started.status;
    for (let poll = 1; poll <= MAX_POLLS && !isFinished(last); poll++) {
      await step.sleep(`wait-${poll}`, POLL_EVERY);
      last = await step.run(`poll-${poll}`, async () => {
        const token = await getDeployToken(userId, target);
        if (!token) {
          throw new NonRetriableError(`The ${label} token was removed.`);
        }
        try {
          const progress = await pollDeploy(fetch, {
            target,
            token,
            providerDeployId: started.providerDeployId,
          });
          let logUpdate: { log: string } | { appendLog: string } | object = {};
          if (progress.log) {
            // A build can print the variables it was given.
            const env = includeEnv ? await loadProjectEnv(projectId) : {};
            logUpdate = { log: redactEnv(progress.log, env) };
          } else if (progress.status !== last) {
            logUpdate = { appendLog: `State: ${progress.status}` };
          }
          await update(deploymentId, {
            status: progress.status === "queued" ? "building" : progress.status,
            url: progress.url,
            error: progress.error,
            ...logUpdate,
          });
          return progress.status;
        } catch (error) {
          return rethrow(error, label);
        }
      });
    }

    if (!isFinished(last)) {
      await step.run("time-out", () =>
        update(deploymentId, {
          status: "error",
          error: `${label} is still building after 10 minutes. Check it on ${label}.`,
        }),
      );
    }
    return { deploymentId, status: last };
  },
);
