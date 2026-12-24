import { NextResponse } from "next/server";
import { z } from "zod";

import { REPO_NAME } from "@/features/source-control/lib/types";
import {
  requireConnectedProject,
  requireUserOctokit,
  withGithub,
} from "@/features/source-control/server/github";
import { getBranchHead } from "@/features/source-control/server/repo";
import {
  branchNameSchema,
  parseSearchParams,
  projectIdSchema,
  syncIdSchema,
} from "@/features/source-control/server/request";
import { startSync } from "@/features/source-control/server/start-sync";
import {
  createBranchRef,
  ownerSchema,
  requireReadOctokit,
} from "@/lib/api/github";
import {
  createRateLimiter,
  RATE_LIMITS,
  sharedRateLimiter,
} from "@/lib/api/rate-limit";
import {
  handleRoute,
  HttpError,
  parseBody,
  requireUserId,
} from "@/lib/api/route";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";

const readLimit = createRateLimiter(RATE_LIMITS.read);
const writeLimit = sharedRateLimiter("write");

const BRANCHES_PER_PAGE = 100;

const querySchema = z.union([
  z.object({ projectId: projectIdSchema }),
  z.object({
    owner: ownerSchema,
    repo: z.string().trim().regex(REPO_NAME, "Invalid repository name"),
  }),
]);

/** Branches of the project's repository, or of `owner/repo` while connecting. */
export const GET = handleRoute("git/branches", async (request: Request) => {
  const userId = await requireUserId();
  readLimit(userId);
  const query = parseSearchParams(request, querySchema);
  const target =
    "projectId" in query
      ? await requireConnectedProject(query.projectId, userId).then(
          ({ git }) => ({ owner: git.owner, repo: git.repo }),
        )
      : query;
  const { octokit } = await requireReadOctokit(
    userId,
    target,
    "Connect GitHub to list branches.",
  );

  const { branches, defaultBranch } = await withGithub(async () => {
    const signal = { request: { signal: request.signal } };
    const [repo, list] = await Promise.all([
      octokit.rest.repos.get({ ...target, ...signal }),
      octokit.paginate(octokit.rest.repos.listBranches, {
        ...target,
        per_page: BRANCHES_PER_PAGE,
        ...signal,
      }),
    ]);
    return {
      defaultBranch: repo.data.default_branch,
      branches: list.map((branch) => branch.name),
    };
  });
  return NextResponse.json({ branches, defaultBranch });
});

const bodySchema = z.object({
  projectId: projectIdSchema,
  action: z.enum(["create", "switch"]),
  name: branchNameSchema,
  syncId: syncIdSchema,
});

interface BranchContext {
  userId: string;
  projectId: Id<"projects">;
  name: string;
  git: { owner: string; repo: string; branch: string; headSha?: string };
  syncId?: string;
}

/** Branches from the synced head on GitHub and moves the project onto it (local changes carry over). */
const createBranch = async ({
  userId,
  projectId,
  name,
  git,
}: BranchContext) => {
  if (!git.headSha) {
    throw new HttpError(400, "Push a first commit before branching.");
  }
  const octokit = await requireUserOctokit(userId);
  await createBranchRef(
    octokit,
    { owner: git.owner, repo: git.repo },
    name,
    git.headSha,
    `A branch named "${name}" already exists.`,
  );
  await convex.mutation(api.git.setBranch, {
    internalKey: getInternalKey(),
    projectId,
    branch: name,
  });
};

/** Moves the project onto an existing branch: needs a clean working tree, then pulls its files. */
const switchBranch = async ({
  userId,
  projectId,
  name,
  git,
  syncId,
}: BranchContext) => {
  const internalKey = getInternalKey();
  const target = { owner: git.owner, repo: git.repo };
  const context = await convex.action(api.git.getSyncContext, {
    internalKey,
    projectId,
  });
  const parts = await convex.query(api.git.readStaged, {
    internalKey,
    projectId,
  });
  if (context?.changes.length || parts.some((part) => part.changed)) {
    throw new HttpError(
      409,
      "Commit or discard your changes before switching branches.",
    );
  }
  const { octokit, access } = await requireReadOctokit(
    userId,
    target,
    "Connect GitHub to switch branches.",
  );
  const head = await withGithub(() => getBranchHead(octokit, target, name));
  if (!head) {
    throw new HttpError(404, `The branch "${name}" has no commits on GitHub.`);
  }
  await convex.mutation(api.git.setBranch, {
    internalKey,
    projectId,
    branch: name,
  });
  try {
    await startSync({
      projectId,
      userId,
      access,
      operation: { kind: "pull", replace: false, importing: false },
      syncId,
    });
  } catch (error) {
    // The files were not pulled, so don't leave the project on the new branch.
    await convex.mutation(api.git.setBranch, {
      internalKey,
      projectId,
      branch: git.branch,
    });
    throw error;
  }
};

/**
 * `create` branches from the synced head and moves the project onto it
 * (local changes carry over). `switch` needs a clean working tree and pulls
 * the other branch's files. `syncing` says whether a pull was started.
 */
export const POST = handleRoute("git/branches", async (request: Request) => {
  const userId = await requireUserId();
  await writeLimit(userId);
  const { projectId, action, name, syncId } = await parseBody(
    request,
    bodySchema,
  );
  const { git } = await requireConnectedProject(projectId, userId);
  if (git.sync?.state === "running") {
    throw new HttpError(409, "Wait for the current sync to finish.");
  }
  if (name === git.branch) {
    return NextResponse.json({ ok: true, syncing: false });
  }
  const context = { userId, projectId, name, git, syncId };
  if (action === "create") await createBranch(context);
  else await switchBranch(context);
  return NextResponse.json({ ok: true, syncing: action === "switch" });
});
