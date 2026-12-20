import { isBinaryFile } from "isbinaryfile";
import { NonRetriableError } from "inngest";
import { Octokit } from "octokit";

import { inngest } from "@/inngest/client";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { getReadGithubToken } from "../lib/github";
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
const MAX_FILE_BYTES = 1024 * 1024;
const MAX_FILES = 1500;
const FILES_PER_STEP = 50;
const FOLDERS_PER_CALL = 200;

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
    const { projectId, userId, owner, repo, branch } = event.data;
    const internalKey = getInternalKey();

    const token = await getReadGithubToken(userId);
    if (!token) {
      throw new NonRetriableError(
        "Connect your GitHub account to import repositories.",
      );
    }
    const octokit = new Octokit({ auth: token });

    await step.run("clear-files", () =>
      convex.mutation(api.github.clearFiles, { internalKey, projectId }),
    );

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
      const files: { path: string; sha: string }[] = [];
      for (const item of data.tree) {
        if (!item.path || isIgnored(item.path)) continue;
        if (item.type === "tree") {
          folders.push(item.path);
        } else if (
          item.type === "blob" &&
          item.sha &&
          (item.size ?? 0) <= MAX_FILE_BYTES
        ) {
          files.push({ path: item.path, sha: item.sha });
        }
      }
      return { folders, files: files.slice(0, MAX_FILES) };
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

    const batches = chunk(tree.files, FILES_PER_STEP);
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

              return (await isBinaryFile(buffer))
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
      }),
    );

    return { projectId, files: tree.files.length };
  },
);
