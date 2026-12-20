import { NextResponse } from "next/server";
import { z } from "zod";

import { REPO_NAME } from "@/features/source-control/lib/types";
import {
  getOctokit,
  isGithubStatus,
  requireConnectedProject,
  requireUserOctokit,
  resolveReadAccess,
  withGithub,
} from "@/features/source-control/server/github";
import { getBranchHead } from "@/features/source-control/server/repo";
import {
  branchNameSchema,
  parseSearchParams,
  projectIdSchema,
} from "@/features/source-control/server/request";
import { startSync } from "@/features/source-control/server/start-sync";
import {
  handleRoute,
  HttpError,
  parseBody,
  requireUserId,
} from "@/lib/api/route";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../../convex/_generated/api";

const querySchema = z.union([
  z.object({ projectId: projectIdSchema }),
  z.object({
    owner: z.string().trim().min(1).max(100),
    repo: z.string().trim().regex(REPO_NAME, "Invalid repository name"),
  }),
]);

/** Branches of the project's repository, or of `owner/repo` while connecting. */
export const GET = handleRoute("git/branches", async (request: Request) => {
  const userId = await requireUserId();
  const query = parseSearchParams(request, querySchema);
  const target =
    "projectId" in query
      ? await requireConnectedProject(query.projectId, userId).then(
          ({ git }) => ({ owner: git.owner, repo: git.repo }),
        )
      : query;
  const octokit = await getOctokit(
    userId,
    await resolveReadAccess(userId, target),
  );
  if (!octokit) throw new HttpError(400, "Connect GitHub to list branches.");

  const { branches, defaultBranch } = await withGithub(async () => {
    const [repo, list] = await Promise.all([
      octokit.rest.repos.get(target),
      octokit.paginate(octokit.rest.repos.listBranches, {
        ...target,
        per_page: 100,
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
});

/**
 * `create` branches from the synced head and moves the project onto it
 * (local changes carry over). `switch` needs a clean working tree and pulls
 * the other branch's files.
 */
export const POST = handleRoute("git/branches", async (request: Request) => {
  const userId = await requireUserId();
  const { projectId, action, name } = await parseBody(request, bodySchema);
  const { git } = await requireConnectedProject(projectId, userId);
  if (git.sync?.state === "running") {
    throw new HttpError(409, "Wait for the current sync to finish.");
  }
  if (name === git.branch) return NextResponse.json({ ok: true });
  const internalKey = getInternalKey();
  const target = { owner: git.owner, repo: git.repo };

  if (action === "create") {
    const headSha = git.headSha;
    if (!headSha) {
      throw new HttpError(400, "Push a first commit before branching.");
    }
    const octokit = await requireUserOctokit(userId);
    await withGithub(async () => {
      try {
        await octokit.rest.git.createRef({
          ...target,
          ref: `refs/heads/${name}`,
          sha: headSha,
        });
      } catch (error) {
        if (isGithubStatus(error, 422)) {
          throw new HttpError(409, `A branch named "${name}" already exists.`);
        }
        throw error;
      }
    });
    await convex.mutation(api.git.setBranch, {
      internalKey,
      projectId,
      branch: name,
    });
    return NextResponse.json({ ok: true });
  }

  const context = await convex.action(api.git.getSyncContext, {
    internalKey,
    projectId,
  });
  if (context?.changes.length) {
    throw new HttpError(
      409,
      "Commit or discard your changes before switching branches.",
    );
  }
  const access = await resolveReadAccess(userId, target);
  const octokit = await getOctokit(userId, access);
  if (!octokit) throw new HttpError(400, "Connect GitHub to switch branches.");
  const head = await withGithub(() => getBranchHead(octokit, target, name));
  if (!head) {
    throw new HttpError(404, `The branch "${name}" has no commits on GitHub.`);
  }
  await convex.mutation(api.git.setBranch, {
    internalKey,
    projectId,
    branch: name,
  });
  await startSync({
    projectId,
    userId,
    access,
    operation: { kind: "pull", replace: false, importing: false },
  });
  return NextResponse.json({ ok: true });
});
