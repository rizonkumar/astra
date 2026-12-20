import { isBinaryFile } from "isbinaryfile";
import { NonRetriableError } from "inngest";
import { Octokit } from "octokit";

import { inngest } from "@/inngest/client";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { MAX_FILE_BYTES, MAX_TEXT_BYTES } from "../lib/file-limits";
import { getImportGithubToken } from "../lib/github";
import { githubImportRequested } from "./events";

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
const MAX_FILES = 1500;
const FILES_PER_STEP = 50;
/** Keeps each step's downloads and `createFiles` args well under Convex's limits. */
const BYTES_PER_STEP = 4 * 1024 * 1024;
const FOLDERS_PER_CALL = 200;

interface TreeFile {
  path: string;
  sha: string;
  size: number;
}

const isIgnored = (path: string) =>
  path.split("/").some((segment) => IGNORED_SEGMENTS.has(segment));

const splitPath = (path: string) => {
  const parts = path.split("/");
  const name = parts.pop() ?? path;
  return { name, parentPath: parts.join("/") };
};

const chunk = <T>(items: T[], size: number) =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, index) =>
    items.slice(index * size, (index + 1) * size),
  );

/** Groups files into batches capped by both count and total bytes. */
const batchFiles = (files: TreeFile[]) => {
  const batches: TreeFile[][] = [];
  let current: TreeFile[] = [];
  let bytes = 0;
  for (const file of files) {
    const full =
      current.length >= FILES_PER_STEP || bytes + file.size > BYTES_PER_STEP;
    if (current.length > 0 && full) {
      batches.push(current);
      current = [];
      bytes = 0;
    }
    current.push(file);
    bytes += file.size;
  }
  if (current.length > 0) batches.push(current);
  return batches;
};

/** A user-facing note about anything the import left out, or undefined. */
const describeSkipped = ({
  found,
  imported,
  tooLarge,
  truncated,
}: {
  found: number;
  imported: number;
  tooLarge: number;
  truncated: boolean;
}) => {
  const notes = [
    imported < found &&
      `Imported ${imported} of ${found} files (limit reached).`,
    tooLarge > 0 &&
      `Skipped ${tooLarge} ${tooLarge === 1 ? "file" : "files"} over ${MAX_FILE_BYTES / 1024 / 1024} MB.`,
    truncated &&
      "GitHub returned a partial file list for this repository, so some files may be missing.",
  ].filter(Boolean);
  return notes.length > 0 ? notes.join(" ") : undefined;
};

const uploadBinary = async (buffer: Buffer) => {
  const uploadUrl = await convex.mutation(api.github.generateUploadUrl, {
    internalKey: getInternalKey(),
  });
  const response = await fetch(uploadUrl, {
    method: "POST",
    headers: { "Content-Type": "application/octet-stream" },
    body: new Uint8Array(buffer),
  });
  if (!response.ok) {
    throw new Error(`Upload failed with status ${response.status}`);
  }
  const { storageId } = (await response.json()) as {
    storageId: Id<"_storage">;
  };
  return storageId;
};

export const importGithubRepo = inngest.createFunction(
  {
    id: "import-github-repo",
    triggers: [githubImportRequested],
    retries: 2,
    onFailure: async ({ event, error, step }) => {
      const original = event.data.event;
      if (!githubImportRequested.is(original)) return;
      await step.run("set-failed-status", () =>
        convex.mutation(api.github.setImportStatus, {
          internalKey: getInternalKey(),
          projectId: original.data.projectId,
          status: "failed",
          error: error.message.slice(0, 300),
        }),
      );
    },
  },
  async ({ event, step }) => {
    const { projectId, userId, access, owner, repo, branch } = event.data;
    const internalKey = getInternalKey();

    // Events from before `access` existed fall back to the user's own token.
    const token = await getImportGithubToken(userId, access ?? "user");
    if (!token) {
      throw new NonRetriableError(
        "Connect your GitHub account to import repositories.",
      );
    }
    const octokit = new Octokit({ auth: token });

    for (let index = 1; ; index++) {
      const cleared = await step.run(`clear-files-${index}`, () =>
        convex.mutation(api.github.clearFiles, { internalKey, projectId }),
      );
      if (cleared) break;
    }

    const tree = await step.run("fetch-tree", async () => {
      const ref =
        branch ??
        (await octokit.rest.repos.get({ owner, repo })).data.default_branch;
      const { data } = await octokit.rest.git.getTree({
        owner,
        repo,
        tree_sha: ref,
        recursive: "true",
      });

      const folders: string[] = [];
      const files: TreeFile[] = [];
      let tooLarge = 0;
      for (const item of data.tree) {
        if (!item.path || isIgnored(item.path)) continue;
        if (item.type === "tree") {
          folders.push(item.path);
        } else if (item.type === "blob" && item.sha) {
          const size = item.size ?? 0;
          if (size > MAX_FILE_BYTES) {
            tooLarge++;
          } else {
            files.push({ path: item.path, sha: item.sha, size });
          }
        }
      }
      const imported = files.slice(0, MAX_FILES);
      return {
        folders,
        files: imported,
        warning: describeSkipped({
          found: files.length,
          imported: imported.length,
          tooLarge,
          truncated: data.truncated,
        }),
      };
    });

    const folderIds = await step.run("create-folders", async () => {
      let known: Record<string, Id<"files">> = {};
      const byDepth = [...tree.folders].sort(
        (a, b) => a.split("/").length - b.split("/").length,
      );
      for (const paths of chunk(byDepth, FOLDERS_PER_CALL)) {
        known = await convex.mutation(api.github.createFolders, {
          internalKey,
          projectId,
          paths,
          known,
        });
      }
      return known;
    });

    const batches = batchFiles(tree.files);
    for (const [index, batch] of batches.entries()) {
      await step.run(
        `import-files-${index + 1}-of-${batches.length}`,
        async () => {
          const files = await Promise.all(
            batch.map(async ({ path, sha }) => {
              const { data } = await octokit.rest.git.getBlob({
                owner,
                repo,
                file_sha: sha,
              });
              const buffer = Buffer.from(data.content, "base64");
              const { name, parentPath } = splitPath(path);
              const parentId = parentPath ? folderIds[parentPath] : undefined;

              const stored =
                buffer.length > MAX_TEXT_BYTES || (await isBinaryFile(buffer));
              return stored
                ? { name, parentId, storageId: await uploadBinary(buffer) }
                : { name, parentId, content: buffer.toString("utf-8") };
            }),
          );
          await convex.mutation(api.github.createFiles, {
            internalKey,
            projectId,
            files,
          });
        },
      );
    }

    await step.run("set-completed-status", () =>
      convex.mutation(api.github.setImportStatus, {
        internalKey,
        projectId,
        status: "completed",
        error: tree.warning,
      }),
    );

    return { projectId, files: tree.files.length };
  },
);
