import { NextResponse } from "next/server";
import { z } from "zod";

import {
  CHOOSE_STRATEGY,
  REPO_NAME,
  type FirstSync,
} from "@/features/source-control/lib/types";
import {
  isGithubStatus,
  requireOwnedProject,
  requireUserOctokit,
  withGithub,
} from "@/features/source-control/server/github";
import { getBranchHead } from "@/features/source-control/server/repo";
import {
  branchNameSchema,
  projectIdSchema,
  syncIdSchema,
} from "@/features/source-control/server/request";
import type { SyncOperation } from "@/features/source-control/server/events";
import { startSync } from "@/features/source-control/server/start-sync";
import { createBranchRef, ownerSchema } from "@/lib/api/github";
import { sharedRateLimiter } from "@/lib/api/rate-limit";
import {
  handleRoute,
  HttpError,
  parseBody,
  requireUserId,
} from "@/lib/api/route";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../../convex/_generated/api";

const bodySchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("existing"),
    projectId: projectIdSchema,
    owner: ownerSchema,
    repo: z.string().trim().regex(REPO_NAME, "Invalid repository name"),
    branch: branchNameSchema,
    /** Required when both the branch and the project already have files. */
    strategy: z.enum(["replace-local", "push-branch"]).optional(),
    newBranch: branchNameSchema.optional(),
    syncId: syncIdSchema,
  }),
  z.object({
    mode: z.literal("create"),
    projectId: projectIdSchema,
    name: z
      .string()
      .trim()
      .regex(REPO_NAME, "Use letters, numbers, dots, dashes or underscores"),
    private: z.boolean(),
    syncId: syncIdSchema,
  }),
]);

const INITIAL_MESSAGE = "Initial commit from Flint";

const limit = sharedRateLimiter("write");

type Body = z.infer<typeof bodySchema>;
type Octokit = Awaited<ReturnType<typeof requireUserOctokit>>;

interface Link {
  owner: string;
  repo: string;
  branch: string;
  headSha?: string;
}

interface ConnectContext {
  projectName: string;
  octokit: Octokit;
  hasFiles: boolean;
  /**
   * Links the project to a repository branch and starts the first sync, if
   * there is one, and answers with it.
   */
  connect: (link: Link, operation: SyncOperation | null) => Promise<Response>;
}

/** Creates a new GitHub repository, links it and runs the first sync. */
const createRepoAndConnect = async (
  { octokit, hasFiles, connect }: ConnectContext,
  body: Extract<Body, { mode: "create" }>,
) => {
  const created = await withGithub(async () => {
    try {
      const { data } = await octokit.rest.repos.createForAuthenticatedUser({
        name: body.name,
        private: body.private,
        description: "Built with Flint",
        auto_init: !hasFiles,
      });
      return data;
    } catch (error) {
      if (isGithubStatus(error, 422)) {
        throw new HttpError(
          409,
          `You already have a repository named "${body.name}".`,
        );
      }
      throw error;
    }
  });
  return await connect(
    {
      owner: created.owner.login,
      repo: created.name,
      branch: created.default_branch ?? "main",
    },
    hasFiles
      ? { kind: "publish", message: INITIAL_MESSAGE }
      : { kind: "pull", replace: false, importing: false },
  );
};

/** Links an existing repository branch, settling a clash between its files and the project's. */
const connectExisting = async (
  context: ConnectContext,
  body: Extract<Body, { mode: "existing" }>,
) => {
  const { octokit, hasFiles, connect } = context;
  const target = { owner: body.owner, repo: body.repo };
  const head = await withGithub(() =>
    getBranchHead(octokit, target, body.branch),
  );

  if (!head || !hasFiles) {
    let operation: SyncOperation | null = null;
    if (head) operation = { kind: "pull", replace: false, importing: false };
    else if (hasFiles) {
      operation = { kind: "publish", message: INITIAL_MESSAGE };
    }
    return await connect({ ...target, branch: body.branch }, operation);
  }

  if (body.strategy === "replace-local") {
    return await connect(
      { ...target, branch: body.branch },
      { kind: "pull", replace: true, importing: false },
    );
  }

  if (body.strategy === "push-branch") {
    return pushToNewBranch(context, target, head.sha, body.newBranch);
  }

  return NextResponse.json(
    {
      error: `"${body.branch}" already has files, and so does this project. Choose which to keep.`,
      code: CHOOSE_STRATEGY,
    },
    { status: 409 },
  );
};

/** Creates `newBranch` at `sha`, links it and publishes the project's files to it. */
const pushToNewBranch = async (
  { projectName, octokit, connect }: ConnectContext,
  target: { owner: string; repo: string },
  sha: string,
  newBranch: string | undefined,
) => {
  if (!newBranch) {
    throw new HttpError(400, "Enter a name for the new branch.");
  }
  await createBranchRef(
    octokit,
    target,
    newBranch,
    sha,
    `A branch named "${newBranch}" exists.`,
  );
  return await connect(
    { ...target, branch: newBranch, headSha: sha },
    { kind: "publish", message: `Push ${projectName} from Flint` },
  );
};

/**
 * Links a project to a repository and runs the first sync: pull into an
 * empty project, push into an empty branch, or (when both have files) what
 * the user chose — replace local files, or push them to a new branch.
 */
export const POST = handleRoute("git/connect", async (request: Request) => {
  const userId = await requireUserId();
  await limit(userId);
  const body = await parseBody(request, bodySchema);
  const { projectId } = body;
  const internalKey = getInternalKey();

  const project = await requireOwnedProject(projectId, userId);
  if (project.git) {
    throw new HttpError(409, "This project is already connected.");
  }
  const octokit = await requireUserOctokit(userId);
  // Checked before a repository is created on GitHub, which can't be undone.
  const { rows: leftover } = await convex.query(api.git.getBaselinePage, {
    internalKey,
    projectId,
    cursor: null,
  });
  if (leftover.length > 0) {
    throw new HttpError(
      409,
      "The previous repository is still disconnecting. Try again in a moment.",
    );
  }
  const syncContext = await convex.action(api.git.getSyncContext, {
    internalKey,
    projectId,
  });

  const context: ConnectContext = {
    projectName: project.name,
    octokit,
    hasFiles: Boolean(syncContext?.hasFiles),
    connect: async (link, operation) => {
      await convex.mutation(api.git.connect, {
        internalKey,
        projectId,
        ...link,
      });
      if (!operation) return NextResponse.json({ ok: true, sync: null });
      await startSync({ projectId, userId, operation, syncId: body.syncId });
      const sync: FirstSync = {
        operation: operation.kind === "pull" ? "pull" : "push",
        owner: link.owner,
        repo: link.repo,
        branch: link.branch,
      };
      return NextResponse.json({ ok: true, sync });
    },
  };
  return body.mode === "create"
    ? createRepoAndConnect(context, body)
    : connectExisting(context, body);
});
