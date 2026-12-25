import "server-only";

import type { FunctionArgs } from "convex/server";
import { NonRetriableError } from "inngest";

import { inngest } from "@/inngest/client";
import { convex, getInternalKey } from "@/lib/convex-server";
import { loadProjectEnv } from "@/features/env/server/project-env";
import { redactSecrets } from "@/lib/redact-secrets";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { cutText } from "../../../../convex/lib/text";
import {
  DEPLOY_TARGETS,
  isFinished,
  netlifyPublishDir,
  type DeployStatus,
} from "../lib/targets";
import { redactBuildText } from "../lib/build-log";
import {
  failureOf,
  type DeployFailure,
  type DeployLogState,
} from "../lib/failure";
import { safeHttpUrl } from "../lib/safe-url";
import { collectProjectFiles } from "./collect-files";
import { deployRequested } from "./events";
import { saveFailureLog } from "./failure-log";
import { DeployApiError } from "./http";
import { pollDeploy, startDeploy } from "./providers";
import { getDeployToken } from "./tokens";

const POLL_EVERY = "4s";
const MAX_ERROR_CHARS = 300;
/** About 10 minutes of polling before giving up on a build. */
const MAX_POLLS = 150;
/** Tries at the build log; hosts may write its end after the build ended. */
const LOG_TRIES = 4;
const LOG_WAIT = "3s";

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
    return cutText(redactSecrets(error.message), 0, MAX_ERROR_CHARS);
  }
  return "The deploy failed. Try again.";
};

/** Stops the job with a message for the user and why. */
class DeployStop extends NonRetriableError {
  constructor(
    message: string,
    readonly failure: DeployFailure,
  ) {
    super(message);
  }
}

/** Keeps why a step failed; `onFailure` only gets the message. */
const noteFailure = async (
  id: Id<"deployments">,
  error: unknown,
  fallback?: DeployFailure,
) => {
  let failure = fallback;
  if (error instanceof DeployStop) failure = error.failure;
  else if (error instanceof DeployApiError) {
    failure = failureOf(error.status, error.message);
  }
  if (failure) await update(id, { failure }).catch(() => undefined);
};

/**
 * Takes the token and the project's variables out of a host's text. When the
 * variables can't be read, none of the text is kept.
 */
const redactHostText = async (
  projectId: Id<"projects">,
  token: string,
  text: string | undefined,
) => {
  if (!text) return undefined;
  try {
    return redactBuildText(text, {
      token,
      env: await loadProjectEnv(projectId),
    });
  } catch {
    return undefined;
  }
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
          error: cutText(redactSecrets(error.message), 0, MAX_ERROR_CHARS),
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

    const upload = async () => {
      const token = await getDeployToken(userId, target);
      if (!token) {
        throw new DeployStop(
          `Add a ${label} token in Settings → Providers first.`,
          "auth",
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
        throw new DeployStop(
          publishDir
            ? `No files in ${publishDir}/. Netlify serves files as they are: build the project so ${publishDir}/ is in Flint, or deploy to Vercel, which builds for you.`
            : "This project has no files to deploy.",
          "files",
        );
      }
      const siteId =
        target === "netlify"
          ? await convex.query(api.deployments.lastSiteForServer, {
              internalKey,
              projectId,
            })
          : null;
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
      return result;
    };
    const started = await step.run("upload", async () => {
      try {
        return await upload();
      } catch (error) {
        await noteFailure(deploymentId, error, "files");
        if (error instanceof DeployApiError && !error.isAuth) {
          // The host may quote the variables it was sent.
          const token = await getDeployToken(userId, target).catch(() => null);
          const message = await redactHostText(
            projectId,
            token ?? "",
            error.message,
          );
          return rethrow(
            new DeployApiError(
              error.status,
              message ?? `${label} refused the deploy.`,
            ),
            label,
          );
        }
        return rethrow(error, label);
      }
    });

    // A step of its own: trying it again must not deploy again.
    await step.run("accepted", () =>
      update(deploymentId, {
        // A deploy that failed at once is polled too, for its reason.
        status: started.status === "ready" ? "ready" : "building",
        providerDeployId: started.providerDeployId,
        url: started.url,
        inspectUrl: started.inspectUrl,
        siteId: started.siteId,
        appendLog: `${label} accepted the deploy. Waiting for it to go live…`,
      }),
    );

    let last: DeployStatus =
      started.status === "error" ? "building" : started.status;
    for (let poll = 1; poll <= MAX_POLLS && !isFinished(last); poll++) {
      await step.sleep(`wait-${poll}`, POLL_EVERY);
      last = await step.run(`poll-${poll}`, async () => {
        const token = await getDeployToken(userId, target);
        if (!token) {
          const removed = new DeployStop(
            `The ${label} token was removed.`,
            "auth",
          );
          await noteFailure(deploymentId, removed);
          throw removed;
        }
        try {
          const progress = await pollDeploy(fetch, {
            target,
            token,
            providerDeployId: started.providerDeployId,
          });
          let logUpdate: { log: string } | { appendLog: string } | object = {};
          // A build can print the project's variables, also ones that were
          // set at the host, and the host's message can quote the build.
          const [log, reason] = await Promise.all(
            [progress.log, progress.error].map((text) =>
              redactHostText(projectId, token, text),
            ),
          );
          if (log) {
            logUpdate = { log };
          } else if (progress.status !== last) {
            logUpdate = { appendLog: `State: ${progress.status}` };
          }
          await update(deploymentId, {
            status: progress.status === "queued" ? "building" : progress.status,
            url: progress.url,
            ...(progress.status === "error" && {
              error: reason ?? `The deploy failed on ${label}.`,
              failure: "build" as const,
              // The part around the error is read next.
              logState: "loading" as const,
            }),
            ...logUpdate,
          });
          return progress.status;
        } catch (error) {
          await noteFailure(deploymentId, error);
          return rethrow(error, label);
        }
      });
    }

    if (!isFinished(last)) {
      await step.run("time-out", () =>
        update(deploymentId, {
          status: "error",
          error: `${label} is still building after 10 minutes. Check it on ${label}.`,
          failure: "timeout",
          logState: "loading",
        }),
      );
    }

    if (last === "error" || !isFinished(last)) {
      let logState: DeployLogState = "empty";
      for (let attempt = 1; attempt <= LOG_TRIES; attempt++) {
        await step.sleep(`wait-log-${attempt}`, LOG_WAIT);
        logState = await step.run(`read-log-${attempt}`, () =>
          saveFailureLog({
            _id: deploymentId,
            projectId,
            ownerId: userId,
            target,
            siteId: started.siteId,
            providerDeployId: started.providerDeployId,
          }),
        );
        if (logState === "ready") break;
      }
      if (logState !== "ready") {
        await step.run("log-missing", () => update(deploymentId, { logState }));
      }
    }
    return { deploymentId, status: last };
  },
);
