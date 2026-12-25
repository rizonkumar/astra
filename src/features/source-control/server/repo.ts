import "server-only";

import { isUtf8 } from "node:buffer";

import { isBinaryFile } from "isbinaryfile";
import type { Octokit } from "octokit";

import {
  MAX_IMPORTED_FILES,
  MAX_TEXT_BYTES,
} from "@/features/projects/lib/file-limits";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { isGithubStatus } from "./github";

export interface RepoTarget {
  owner: string;
  repo: string;
}

export interface BranchHead {
  sha: string;
  treeSha: string;
}

export type BlobMode = "100644" | "100755" | "120000";

export interface RemoteBlob {
  path: string;
  sha: string;
  size: number;
  mode: BlobMode;
}

/** Paths never synced into a project (dependencies and build output). */
const IGNORED_SEGMENTS = new Set([
  ".git",
  "node_modules",
  ".next",
  "dist",
  "build",
  "vendor",
  ".turbo",
  ".vercel",
]);

/** Most files a pull brings into a project. */
export const MAX_SYNCED_FILES = MAX_IMPORTED_FILES;

export const isIgnoredPath = (path: string) =>
  path.split("/").some((segment) => IGNORED_SEGMENTS.has(segment));

const BLOB_MODES = new Set<string>(["100644", "100755", "120000"]);

/** A commit and its tree. */
export const getCommitHead = async (
  octokit: Octokit,
  target: RepoTarget,
  sha: string,
): Promise<BranchHead> => {
  const { data: commit } = await octokit.rest.git.getCommit({
    ...target,
    commit_sha: sha,
  });
  return { sha: commit.sha, treeSha: commit.tree.sha };
};

/** The branch's latest commit, or null when the branch (or repository) is empty. */
export const getBranchHead = async (
  octokit: Octokit,
  { owner, repo }: RepoTarget,
  branch: string,
): Promise<BranchHead | null> => {
  try {
    const { data: ref } = await octokit.rest.git.getRef({
      owner,
      repo,
      ref: `heads/${branch}`,
    });
    return await getCommitHead(octokit, { owner, repo }, ref.object.sha);
  } catch (error) {
    if (isGithubStatus(error, 404, 409)) return null;
    throw error;
  }
};

/**
 * Creates a missing branch and returns the head it starts from: the default
 * branch's head, or, in an empty repository, a first commit (a README) so the
 * Git Data API can build on it (GitHub rejects trees and commits there).
 */
export const createMissingBranch = async (
  octokit: Octokit,
  target: RepoTarget,
  branch: string,
): Promise<BranchHead> => {
  const { data: repo } = await octokit.rest.repos.get({ ...target });
  const defaultBranch = repo.default_branch;
  let base = await getBranchHead(octokit, target, defaultBranch);
  if (!base) {
    // No `branch`: GitHub creates the default branch in an empty repository.
    await octokit.rest.repos.createOrUpdateFileContents({
      ...target,
      path: "README.md",
      message: "Initial commit",
      content: Buffer.from(`# ${target.repo}\n`).toString("base64"),
    });
    base = await getBranchHead(octokit, target, defaultBranch);
    if (!base) {
      throw new Error("GitHub didn't create the first commit.");
    }
  }
  if (branch === defaultBranch) return base;
  try {
    await octokit.rest.git.createRef({
      ...target,
      ref: `refs/heads/${branch}`,
      sha: base.sha,
    });
    return base;
  } catch (error) {
    // Created meanwhile: build on whatever it points at now.
    const existing = isGithubStatus(error, 422)
      ? await getBranchHead(octokit, target, branch)
      : null;
    if (existing) return existing;
    throw error;
  }
};

/** Every blob in a tree (recursive), with GitHub's truncation flag. */
export const readTree = async (
  octokit: Octokit,
  target: RepoTarget,
  treeSha: string,
) => {
  const { data } = await octokit.rest.git.getTree({
    ...target,
    tree_sha: treeSha,
    recursive: "true",
  });
  const blobs: RemoteBlob[] = [];
  for (const item of data.tree) {
    if (item.type !== "blob" || !item.path || !item.sha) continue;
    blobs.push({
      path: item.path,
      sha: item.sha,
      size: item.size ?? 0,
      mode: BLOB_MODES.has(item.mode ?? "")
        ? (item.mode as BlobMode)
        : "100644",
    });
  }
  return { blobs, truncated: data.truncated };
};

export const readBlob = async (
  octokit: Octokit,
  target: RepoTarget,
  sha: string,
) => {
  const { data } = await octokit.rest.git.getBlob({ ...target, file_sha: sha });
  return Buffer.from(data.content, "base64");
};

/**
 * Whether bytes belong in file storage rather than inline text. Text in
 * another encoding does too: read as UTF-8 and pushed again, it loses letters.
 */
export const isStoredContent = async (buffer: Buffer) =>
  buffer.length > MAX_TEXT_BYTES ||
  !isUtf8(buffer) ||
  (await isBinaryFile(buffer));

const STORAGE_TIMEOUT_MS = 30_000;

const uploadToStorage = async (buffer: Buffer) => {
  const uploadUrl = await convex.mutation(api.github.generateUploadUrl, {
    internalKey: getInternalKey(),
  });
  const response = await fetch(uploadUrl, {
    method: "POST",
    headers: { "Content-Type": "application/octet-stream" },
    body: new Uint8Array(buffer),
    signal: AbortSignal.timeout(STORAGE_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`Upload failed with status ${response.status}`);
  }
  const { storageId } = (await response.json()) as {
    storageId: Id<"_storage">;
  };
  return storageId;
};

/** Repository bytes as a project file: inline text, or a stored blob. */
export const toFileData = async (buffer: Buffer) =>
  (await isStoredContent(buffer))
    ? { storageId: await uploadToStorage(buffer) }
    : { content: buffer.toString("utf-8") };

/** Stored file bytes; throws on a bad status so an error page is never committed. */
const downloadStoredFile = async (url: string) => {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(STORAGE_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(
      `Reading a stored file failed with status ${response.status}`,
    );
  }
  return Buffer.from(await response.arrayBuffer());
};

/** A local file as a GitHub blob; returns the blob SHA. */
export const createBlob = async (
  octokit: Octokit,
  target: RepoTarget,
  file: { content?: string; storageUrl: string | null },
) => {
  const body = file.storageUrl
    ? {
        content: (await downloadStoredFile(file.storageUrl)).toString("base64"),
        encoding: "base64",
      }
    : { content: file.content ?? "", encoding: "utf-8" };
  const { data } = await octokit.rest.git.createBlob({ ...target, ...body });
  return data.sha;
};
