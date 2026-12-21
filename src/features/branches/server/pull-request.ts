import "server-only";

import type { Octokit } from "octokit";

import {
  isGithubStatus,
  requireUserOctokit,
  withGithub,
} from "@/features/source-control/server/github";
import {
  createBlob,
  getBranchHead,
  readTree,
  type BlobMode,
  type RepoTarget,
} from "@/features/source-control/server/repo";
import { mapWithLimit } from "@/features/source-control/lib/concurrency";
import { HttpError } from "@/lib/api/route";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

type PullState = "open" | "closed" | "merged";

/** A branch the user owns in a project linked to GitHub, with its files. */
const requirePushable = async (userId: string, branchId: Id<"branches">) => {
  const found = await convex.query(api.branches.getForPush, {
    internalKey: getInternalKey(),
    branchId,
  });
  if (!found || found.ownerId !== userId) {
    throw new HttpError(404, "Branch not found");
  }
  if (!found.git) {
    throw new HttpError(
      400,
      "This project isn't on GitHub. Connect a repository in Source control first.",
    );
  }
  return { ...found, git: found.git };
};

const stateOf = (pull: {
  state: string;
  merged_at?: string | null;
}): PullState => {
  if (pull.merged_at) return "merged";
  return pull.state === "open" ? "open" : "closed";
};

const savePullRequest = (
  branchId: Id<"branches">,
  pr: { number: number; url: string; state: PullState; headSha: string },
) =>
  convex.mutation(api.branches.setPullRequest, {
    internalKey: getInternalKey(),
    branchId,
    pr: { ...pr, updatedAt: Date.now() },
  });

const BLOB_CONCURRENCY = 5;

/**
 * Points `heads/<name>` at `sha`, creating the ref when it doesn't exist.
 * When `expectedHead` is known, the ref is only overwritten if it still
 * points there, so commits pushed straight to GitHub aren't lost.
 */
const setRef = async (
  octokit: Octokit,
  target: RepoTarget,
  name: string,
  sha: string,
  expectedHead?: string,
) => {
  let current: string | null = null;
  try {
    const { data } = await octokit.rest.git.getRef({
      ...target,
      ref: `heads/${name}`,
    });
    current = data.object.sha;
  } catch (error) {
    if (!isGithubStatus(error, 404)) throw error;
  }
  if (current === null) {
    await octokit.rest.git.createRef({
      ...target,
      ref: `refs/heads/${name}`,
      sha,
    });
    return;
  }
  if (expectedHead && current !== expectedHead) {
    throw new HttpError(
      409,
      `"${name}" has new commits on GitHub. Merge or close that pull request first.`,
    );
  }
  // The new commit sits on the base branch, not on the old head, so this is
  // not a fast-forward.
  await octokit.rest.git.updateRef({
    ...target,
    ref: `heads/${name}`,
    sha,
    force: true,
  });
};

/**
 * Pushes the branch's files as a real git branch (one commit on top of the
 * linked branch's head on GitHub) and opens a pull request for it, or
 * reuses the open one. Only the branch's own changes go in; unpushed edits
 * on main stay out.
 */
export const openPullRequest = async (
  userId: string,
  branchId: Id<"branches">,
) => {
  const { branch, git, files, title } = await requirePushable(userId, branchId);
  if (branch.status !== "open") {
    throw new HttpError(400, `This branch was already ${branch.status}.`);
  }
  if (files.length === 0) {
    throw new HttpError(400, "This branch has no changes to push yet.");
  }
  const octokit = await requireUserOctokit(userId);
  const target = { owner: git.owner, repo: git.repo };

  return await withGithub(async () => {
    const head = await getBranchHead(octokit, target, git.branch);
    if (!head) {
      throw new HttpError(
        400,
        `"${git.branch}" has no commits on GitHub yet. Push main first.`,
      );
    }
    const { blobs } = await readTree(octokit, target, head.treeSha);
    // Keep each existing file's mode (an executable stays executable).
    const modes = new Map(blobs.map((blob) => [blob.path, blob.mode]));
    const modeOf = (path: string): BlobMode => modes.get(path) ?? "100644";
    const entries = await mapWithLimit(
      files,
      BLOB_CONCURRENCY,
      async (file) => {
        if (file.deleted) {
          // GitHub rejects deleting a path its tree doesn't have.
          if (!modes.has(file.path)) return null;
          return {
            path: file.path,
            mode: modeOf(file.path),
            type: "blob" as const,
            sha: null,
          };
        }
        return {
          path: file.path,
          mode: modeOf(file.path),
          type: "blob" as const,
          sha: await createBlob(octokit, target, {
            content: file.content,
            storageUrl: null,
          }),
        };
      },
    );
    const tree = entries.filter((entry) => entry !== null);
    const { data: newTree } = await octokit.rest.git.createTree({
      ...target,
      base_tree: head.treeSha,
      tree,
    });
    const { data: commit } = await octokit.rest.git.createCommit({
      ...target,
      message: title,
      tree: newTree.sha,
      parents: [head.sha],
    });
    await setRef(octokit, target, branch.name, commit.sha, branch.pr?.headSha);

    const { data: open } = await octokit.rest.pulls.list({
      ...target,
      head: `${git.owner}:${branch.name}`,
      state: "open",
      per_page: 1,
    });
    const pull =
      open[0] ??
      (
        await octokit.rest.pulls.create({
          ...target,
          title,
          head: branch.name,
          base: git.branch,
          body: `Opened from Flint thread branch \`${branch.name}\`.`,
        })
      ).data;
    const pr = {
      number: pull.number,
      url: pull.html_url,
      state: stateOf(pull),
      headSha: commit.sha,
    };
    await savePullRequest(branchId, pr);
    return pr;
  });
};

/** Reads the pull request's state from GitHub (open, closed or merged). */
export const refreshPullRequest = async (
  userId: string,
  branchId: Id<"branches">,
) => {
  const { branch, git } = await requirePushable(userId, branchId);
  if (!branch.pr) return null;
  const octokit = await requireUserOctokit(userId);
  return await withGithub(async () => {
    const { data: pull } = await octokit.rest.pulls.get({
      owner: git.owner,
      repo: git.repo,
      pull_number: branch.pr!.number,
    });
    const pr = {
      number: pull.number,
      url: pull.html_url,
      state: stateOf(pull),
      headSha: branch.pr!.headSha,
    };
    if (pr.state !== branch.pr!.state) await savePullRequest(branchId, pr);
    return pr;
  });
};
