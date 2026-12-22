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
  getCommitHead,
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
export const requirePushable = async (
  userId: string,
  branchId: Id<"branches">,
) => {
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

export const savePullRequest = (
  branchId: Id<"branches">,
  pr: {
    number: number;
    url: string;
    state: PullState;
    headSha: string;
    /** The branch's `updatedAt` when its files were read for the push. */
    pushedAt?: number;
  },
) =>
  convex.mutation(api.branches.setPullRequest, {
    internalKey: getInternalKey(),
    branchId,
    pr: { ...pr, updatedAt: Date.now() },
  });

const BLOB_CONCURRENCY = 5;

/** The sha `heads/<name>` points at, or null when the branch doesn't exist. */
const readRef = async (octokit: Octokit, target: RepoTarget, name: string) => {
  try {
    const { data } = await octokit.rest.git.getRef({
      ...target,
      ref: `heads/${name}`,
    });
    return data.object.sha;
  } catch (error) {
    if (isGithubStatus(error, 404)) return null;
    throw error;
  }
};

/**
 * Throws a 409 unless the remote branch is absent or still at the head this
 * app last pushed, so commits pushed straight to GitHub aren't lost. A remote
 * branch we have no record of is treated as someone else's work.
 */
export const assertRefWritable = (
  name: string,
  current: string | null,
  expectedHead?: string,
) => {
  if (current === null || current === expectedHead) return;
  throw new HttpError(
    409,
    `"${name}" has new commits on GitHub. Merge or close that pull request first.`,
  );
};

/** Points `heads/<name>` at `sha`, creating the ref when it is absent. */
const writeRef = async (
  octokit: Octokit,
  target: RepoTarget,
  name: string,
  sha: string,
  current: string | null,
) => {
  if (current === null) {
    await octokit.rest.git.createRef({
      ...target,
      ref: `refs/heads/${name}`,
      sha,
    });
    return;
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

/** Says where it came from, and closes the thread's issue once merged. */
export const pullRequestBody = (
  branch: string,
  git: { owner: string; repo: string },
  issue: { number: number; url: string } | null,
) => {
  // The project may have been linked to another repository since.
  const here =
    issue?.url ===
    `https://github.com/${git.owner}/${git.repo}/issues/${issue?.number}`;
  const origin = `Opened from Flint thread branch \`${branch}\`.`;
  return issue && here ? `Closes #${issue.number}\n\n${origin}` : origin;
};

/**
 * Pushes the branch's files as a real git branch and opens a pull request for
 * it, or reuses the open one. The commit sits on the last commit this project
 * synced, which is what the files were made from: commits pushed to GitHub
 * since are then merged there instead of being undone. Only the branch's own
 * changes go in; unpushed edits on main stay out.
 */
export const openPullRequest = async (
  userId: string,
  branchId: Id<"branches">,
) => {
  const { branch, git, files, title, issue, pushedSha, conflicts } =
    await requirePushable(userId, branchId);
  if (branch.status !== "open") {
    throw new HttpError(400, `This branch was already ${branch.status}.`);
  }
  if (files.length === 0) {
    throw new HttpError(400, "This branch has no changes to push yet.");
  }
  if (conflicts.length > 0) {
    throw new HttpError(
      409,
      `${conflicts.length === 1 ? `${conflicts[0]} was` : `${conflicts.length} files were`} also changed on main. Resolve the conflicts first.`,
    );
  }
  const octokit = await requireUserOctokit(userId);
  const target = { owner: git.owner, repo: git.repo };
  // Older branches only have it with their pull request.
  const expected = pushedSha ?? branch.pr?.headSha;

  return await withGithub(async () => {
    const latest = await getBranchHead(octokit, target, git.branch);
    if (!latest) {
      throw new HttpError(
        400,
        `"${git.branch}" has no commits on GitHub yet. Push main first.`,
      );
    }
    if (!git.headSha) {
      throw new HttpError(
        400,
        "This project hasn't synced with GitHub yet. Pull in Source control first.",
      );
    }
    const head = await getCommitHead(octokit, target, git.headSha);
    // Fail fast, before uploading anything, if the remote branch moved.
    const currentRef = await readRef(octokit, target, branch.name);
    assertRefWritable(branch.name, currentRef, expected);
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
    // Re-read right before writing: the branch may have moved meanwhile.
    const latestRef = await readRef(octokit, target, branch.name);
    assertRefWritable(branch.name, latestRef, expected);
    await writeRef(octokit, target, branch.name, commit.sha, latestRef);
    // Saved before the pull request: if that fails, the next try must know
    // that these commits are ours.
    await convex.mutation(api.branches.setPushedSha, {
      internalKey: getInternalKey(),
      branchId,
      sha: commit.sha,
    });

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
          body: pullRequestBody(branch.name, git, issue),
        })
      ).data;
    const pr = {
      number: pull.number,
      url: pull.html_url,
      state: stateOf(pull),
      headSha: commit.sha,
      pushedAt: branch.updatedAt,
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
      pushedAt: branch.pr!.pushedAt,
    };
    if (pr.state !== branch.pr!.state) await savePullRequest(branchId, pr);
    return pr;
  });
};
