import "server-only";

import type { Octokit } from "octokit";

import { requireReadOctokit } from "@/lib/api/github";
import {
  requireUserOctokit,
  withGithub,
} from "@/features/source-control/server/github";
import type { RepoTarget } from "@/features/source-control/server/repo";

/** The pull request a review thread is about. */
export interface PullRef extends RepoTarget {
  number: number;
}

export interface PullFile {
  path: string;
  status: string;
  added: number;
  removed: number;
  /** Missing for binary files and very large changes. */
  patch: string | null;
}

export interface PullDetails {
  title: string;
  description: string;
  author: string | null;
  base: string;
  headSha: string;
  files: PullFile[];
  /** More files changed than were read. */
  truncated: boolean;
}

const PAGE_SIZE = 100;
const MAX_PAGES = 3;
/** A review calls several tools in a row; each would read all of it again. */
const TTL_MS = 60_000;
const MAX_CACHED = 50;
const cache = new Map<
  string,
  { expires: number; details: Promise<PullDetails> }
>();

const readFiles = async (octokit: Octokit, pull: PullRef) => {
  const { number: pull_number, owner, repo } = pull;
  const files: PullFile[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const { data } = await octokit.rest.pulls.listFiles({
      owner,
      repo,
      pull_number,
      per_page: PAGE_SIZE,
      page,
    });
    files.push(
      ...data.map((file) => ({
        path: file.filename,
        status: file.status,
        added: file.additions,
        removed: file.deletions,
        patch: file.patch ?? null,
      })),
    );
    if (data.length < PAGE_SIZE) break;
  }
  return files;
};

const readOctokit = async (userId: string, { owner, repo }: PullRef) =>
  (
    await requireReadOctokit(
      userId,
      { owner, repo },
      "Connect GitHub to read pull requests.",
    )
  ).octokit;

const loadPull = async (
  userId: string,
  pull: PullRef,
): Promise<PullDetails> => {
  const octokit = await readOctokit(userId, pull);
  const { owner, repo, number: pull_number } = pull;
  return withGithub(async () => {
    const [{ data }, files] = await Promise.all([
      octokit.rest.pulls.get({ owner, repo, pull_number }),
      readFiles(octokit, pull),
    ]);
    return {
      title: data.title,
      description: data.body ?? "",
      author: data.user?.login ?? null,
      base: data.base.ref,
      headSha: data.head.sha,
      files,
      truncated: data.changed_files > files.length,
    };
  });
};

/** A pull request and its diff, with the user's own access to it. */
export const readPull = (userId: string, pull: PullRef) => {
  const key = `${userId}:${pull.owner}/${pull.repo}#${pull.number}`;
  const cached = cache.get(key);
  if (cached && cached.expires > Date.now()) return cached.details;
  const details = loadPull(userId, pull);
  cache.delete(key);
  cache.set(key, { expires: Date.now() + TTL_MS, details });
  while (cache.size > MAX_CACHED) {
    cache.delete(cache.keys().next().value!);
  }
  details.catch(() => {
    if (cache.get(key)?.details === details) cache.delete(key);
  });
  return details;
};

/** A file as the pull request has it, or null when it isn't text. */
export const readPullFile = async (
  userId: string,
  pull: PullRef,
  path: string,
) => {
  const { headSha } = await readPull(userId, pull);
  const octokit = await readOctokit(userId, pull);
  const { data } = await withGithub(() =>
    octokit.rest.repos.getContent({
      owner: pull.owner,
      repo: pull.repo,
      path,
      ref: headSha,
    }),
  );
  if (Array.isArray(data) || data.type !== "file" || !data.content) return null;
  const text = Buffer.from(data.content, "base64").toString("utf-8");
  return text.includes("\u0000") ? null : text;
};

export interface LineComment {
  path: string;
  line: number;
  body: string;
}

/**
 * Posts comments on lines of the diff as one review, with nothing above
 * them. `headSha` is the commit they were written about.
 */
export const postComments = async (
  userId: string,
  pull: PullRef,
  headSha: string,
  comments: LineComment[],
) => {
  const octokit = await requireUserOctokit(userId);
  const { data } = await withGithub(() =>
    octokit.rest.pulls.createReview({
      owner: pull.owner,
      repo: pull.repo,
      pull_number: pull.number,
      commit_id: headSha,
      event: "COMMENT",
      comments: comments.map(({ path, line, body }) => ({
        path,
        line,
        body,
        side: "RIGHT",
      })),
    }),
  );
  return data.html_url;
};
