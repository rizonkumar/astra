import "server-only";

import { ConvexError } from "convex/values";
import { NonRetriableError, type GetStepTools } from "inngest";
import type { Octokit } from "octokit";

import { MAX_FILE_BYTES } from "@/features/projects/lib/file-limits";
import { inngest } from "@/inngest/client";
import { convex, getInternalKey } from "@/lib/convex-server";
import { isSecretFile } from "@/lib/secret-paths";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { gitSyncRequested, type SyncOperation } from "./events";
import {
  getConnectGithubMessage,
  describeGithubError,
  getSyncOctokit,
  isGithubStatus,
  safeErrorMessage,
} from "./github";
import {
  createBlob,
  getBranchHead,
  createMissingBranch,
  isIgnoredPath,
  MAX_SYNCED_FILES,
  readBlob,
  readTree,
  toFileData,
  type BlobMode,
  type BranchHead,
  type RemoteBlob,
  type RepoTarget,
} from "./repo";

type Step = GetStepTools<typeof inngest>;

interface SyncJob {
  step: Step;
  octokit: Octokit;
  projectId: Id<"projects">;
  target: RepoTarget;
  branch: string;
  /** The commit the project last synced with; none before its first sync. */
  headSha: string | undefined;
  internalKey: string;
}

interface PushedBlob {
  path: string;
  blobSha: string;
  fileUpdatedAt: number;
  /** None for a staged part of a file deleted since. */
  fileId?: Id<"files">;
}

export const PULL_FIRST_MESSAGE =
  "The branch has new commits on GitHub. Pull first, then push again.";

/** Files whose blobs are read or created in one step. */
const FILES_PER_STEP = 25;
/** Keeps each pull step's downloads and mutation args well under Convex's limits. */
const BYTES_PER_STEP = 4 * 1024 * 1024;
/** Text read per push step; text files are up to ~0.8 MB each. */
const PUSH_FILES_PER_STEP = 10;
const RECORDS_PER_CALL = 200;
const PUBLISH_PAGE = { numItems: 50, maximumBytesRead: 4 * 1024 * 1024 };

const branchGone = (branch: string) =>
  `The branch "${branch}" no longer exists on GitHub.`;

const chunk = <T>(items: T[], size: number) =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, index) =>
    items.slice(index * size, (index + 1) * size),
  );

/** Batches capped by both count and total bytes. */
const batchBlobs = (blobs: RemoteBlob[]) => {
  const batches: RemoteBlob[][] = [];
  let current: RemoteBlob[] = [];
  let bytes = 0;
  for (const blob of blobs) {
    const full =
      current.length >= FILES_PER_STEP || bytes + blob.size > BYTES_PER_STEP;
    if (current.length > 0 && full) {
      batches.push(current);
      current = [];
      bytes = 0;
    }
    current.push(blob);
    bytes += blob.size;
  }
  if (current.length > 0) batches.push(current);
  return batches;
};

/** GitHub rejections that retrying can't fix fail the job with a readable message. */
const github = async <T>(run: () => Promise<T>): Promise<T> => {
  try {
    return await run();
  } catch (error) {
    if (isGithubStatus(error, 401, 403, 404, 409, 422)) {
      throw new NonRetriableError(describeGithubError(error) ?? "GitHub error");
    }
    throw error;
  }
};

/** A note about remote files a pull left out, or undefined. */
const describeSkipped = (skipped: {
  overLimit: number;
  tooLarge: number;
  truncated: boolean;
}) => {
  const notes = [
    skipped.overLimit > 0 &&
      `Skipped ${skipped.overLimit} files past the ${MAX_SYNCED_FILES}-file limit.`,
    skipped.tooLarge > 0 &&
      `Skipped ${skipped.tooLarge} ${skipped.tooLarge === 1 ? "file" : "files"} over ${MAX_FILE_BYTES / 1024 / 1024} MB.`,
    skipped.truncated &&
      "GitHub returned a partial file list for this repository, so some files may be missing.",
  ].filter(Boolean);
  return notes.length > 0 ? notes.join(" ") : undefined;
};

const MAX_NAMED_SECRETS = 3;

/** A note about files a first push left out: they could hold passwords. */
export const describeSecrets = (paths: string[]) => {
  if (paths.length === 0) return undefined;
  const named = paths.slice(0, MAX_NAMED_SECRETS).join(", ");
  const others = paths.length - MAX_NAMED_SECRETS;
  return `${named}${others > 0 ? ` and ${others} more` : ""} can hold secrets, so nothing of them went to GitHub. To push one anyway, stage it under Changes.`;
};

const finish = (
  job: SyncJob,
  headSha: string | undefined,
  note?: string | null,
) =>
  convex.mutation(api.git.finishSync, {
    internalKey: job.internalKey,
    projectId: job.projectId,
    headSha,
    note,
  });

const clearAll = async (job: SyncJob, what: "files" | "baseline") => {
  const clear =
    what === "files" ? api.github.clearFiles : api.git.clearBaseline;
  for (let index = 1; ; index++) {
    const done = await job.step.run(`clear-${what}-${index}`, () =>
      convex.mutation(clear, {
        internalKey: job.internalKey,
        projectId: job.projectId,
      }),
    );
    if (done) return;
  }
};

const recordPushed = async (
  job: SyncJob,
  entries: ({ path: string; deleted: true } | PushedBlob)[],
) => {
  for (const [index, batch] of chunk(entries, RECORDS_PER_CALL).entries()) {
    await job.step.run(`record-push-${index + 1}`, () =>
      convex.mutation(api.git.recordPush, {
        internalKey: job.internalKey,
        projectId: job.projectId,
        entries: batch,
      }),
    );
  }
};

/** Builds a commit on `head` and fast-forwards the branch to it. */
const commitTree = async (
  job: SyncJob,
  {
    head,
    message,
    blobs,
    deleted = [],
    replaceTree,
  }: {
    head: BranchHead;
    message: string;
    blobs: PushedBlob[];
    deleted?: string[];
    /** Use only these files as the tree instead of editing `head`'s tree. */
    replaceTree: boolean;
  },
) =>
  job.step.run("commit", () =>
    github(async () => {
      const { octokit, target } = job;
      const { blobs: current } = await readTree(octokit, target, head.treeSha);
      const modes = new Map(current.map((blob) => [blob.path, blob.mode]));
      const mode = (path: string): BlobMode => modes.get(path) ?? "100644";

      const { data: tree } = await octokit.rest.git.createTree({
        ...target,
        base_tree: replaceTree ? undefined : head.treeSha,
        tree: [
          ...blobs.map(({ path, blobSha }) => ({
            path,
            sha: blobSha,
            mode: mode(path),
            type: "blob" as const,
          })),
          // A path already gone on GitHub has nothing to delete (and the
          // tree call would fail on it).
          ...deleted
            .filter((path) => modes.has(path))
            .map((path) => ({
              path,
              sha: null,
              mode: mode(path),
              type: "blob" as const,
            })),
        ],
      });
      const { data: commit } = await octokit.rest.git.createCommit({
        ...target,
        message,
        tree: tree.sha,
        parents: [head.sha],
      });
      try {
        await octokit.rest.git.updateRef({
          ...target,
          ref: `heads/${job.branch}`,
          sha: commit.sha,
          force: false,
        });
      } catch (error) {
        if (isGithubStatus(error, 422)) {
          throw new NonRetriableError(PULL_FIRST_MESSAGE);
        }
        throw error;
      }
      return commit.sha;
    }),
  );

/** Every synced path → blob SHA, read in bounded pages. */
const readBaseline = async (internalKey: string, projectId: Id<"projects">) => {
  const rows: { path: string; blobSha: string }[] = [];
  let cursor: string | null = null;
  for (;;) {
    const page: Awaited<ReturnType<typeof readBaselinePage>> =
      await readBaselinePage(internalKey, projectId, cursor);
    rows.push(...page.rows);
    if (page.isDone) return rows;
    cursor = page.continueCursor;
  }
};

const readBaselinePage = (
  internalKey: string,
  projectId: Id<"projects">,
  cursor: string | null,
) => convex.query(api.git.getBaselinePage, { internalKey, projectId, cursor });

const pull = async (
  job: SyncJob,
  operation: Extract<SyncOperation, { kind: "pull" }>,
) => {
  const { step, octokit, target, internalKey, projectId } = job;
  const head = await step.run("resolve-head", () =>
    github(() => getBranchHead(octokit, target, job.branch)),
  );

  if (!head && job.headSha) throw new NonRetriableError(branchGone(job.branch));

  // Plan first: the remote tree is read and checked before anything local is
  // cleared, so a failed GitHub call can't leave the project empty. A
  // replacing pull plans against an empty baseline (every file is fetched).
  const plan = head
    ? await step.run("plan-pull", async () => {
        const [tree, baseline] = await Promise.all([
          github(() => readTree(octokit, target, head.treeSha)),
          operation.replace
            ? Promise.resolve([])
            : readBaseline(internalKey, projectId),
        ]);
        const synced = new Map(baseline.map((row) => [row.path, row.blobSha]));
        const remotePaths = new Set(tree.blobs.map((blob) => blob.path));
        const wanted = tree.blobs.filter(
          (blob) => !isIgnoredPath(blob.path) && blob.size <= MAX_FILE_BYTES,
        );
        // Files synced before come first: leaving one out as others are added
        // would keep it old here, and the next push would undo GitHub's.
        const accepted = [
          ...wanted.filter((blob) => synced.has(blob.path)),
          ...wanted.filter((blob) => !synced.has(blob.path)),
        ].slice(0, MAX_SYNCED_FILES);
        return {
          fetch: accepted.filter((blob) => synced.get(blob.path) !== blob.sha),
          deleted: baseline
            .filter((row) => !remotePaths.has(row.path))
            .map((row) => row.path),
          warning: describeSkipped({
            overLimit: wanted.length - accepted.length,
            tooLarge: tree.blobs.filter(
              (blob) => !isIgnoredPath(blob.path) && blob.size > MAX_FILE_BYTES,
            ).length,
            truncated: tree.truncated,
          }),
        };
      })
    : { fetch: [], deleted: [], warning: undefined };

  const batches = batchBlobs(plan.fetch);

  if (operation.replace) {
    await step.run("check-room", async () => {
      try {
        await convex.query(api.github.assertRoomToReplace, {
          internalKey,
          projectId,
          bytes: plan.fetch.reduce((bytes, { size }) => bytes + size, 0),
        });
      } catch (error) {
        if (error instanceof ConvexError) {
          throw new NonRetriableError(String(error.data));
        }
        throw error;
      }
    });
    // Clearing can't be undone and the file batches below run as separate
    // steps, so a blob that can't be read must fail the pull before anything
    // is cleared, not after the project is already empty. Each blob is
    // downloaded once here and discarded; the batches below download it
    // again, so a replacing pull costs twice the transfer.
    for (const [index, batch] of batches.entries()) {
      await step.run(`verify-files-${index + 1}-of-${batches.length}`, () =>
        Promise.all(
          batch.map(({ sha }) => github(() => readBlob(octokit, target, sha))),
        ).then(() => undefined),
      );
    }
    await clearAll(job, "files");
    await clearAll(job, "baseline");
  }

  // Deletions first: a folder can have become a file, or the reverse.
  for (const [index, paths] of chunk(
    plan.deleted,
    RECORDS_PER_CALL,
  ).entries()) {
    await step.run(`pull-deletions-${index + 1}`, () =>
      convex.mutation(api.git.applyRemote, {
        internalKey,
        projectId,
        entries: paths.map((path) => ({ path, deleted: true as const })),
        force: false,
      }),
    );
  }

  for (const [index, batch] of batches.entries()) {
    await step.run(`pull-files-${index + 1}-of-${batches.length}`, async () => {
      const entries = await Promise.all(
        batch.map(async ({ path, sha }) => ({
          path,
          sha,
          ...(await toFileData(
            await github(() => readBlob(octokit, target, sha)),
          )),
        })),
      );
      await convex.mutation(api.git.applyRemote, {
        internalKey,
        projectId,
        entries,
        force: false,
      });
    });
  }

  await step.run("finish-pull", async () => {
    // An import shows its own note next to the project's name.
    const note = operation.importing ? null : (plan.warning ?? null);
    await finish(job, head?.sha, note);
    if (operation.importing) {
      await convex.mutation(api.github.setImportStatus, {
        internalKey,
        projectId,
        status: "completed",
        error: plan.warning,
      });
    }
  });
};

const push = async (
  job: SyncJob,
  operation: Extract<SyncOperation, { kind: "push" }>,
) => {
  const { step, octokit, target, internalKey, projectId } = job;
  const plan = await step.run("plan-push", async () => {
    const context = await convex.action(api.git.getSyncContext, {
      internalKey,
      projectId,
    });
    const existing = await github(() =>
      getBranchHead(octokit, target, job.branch),
    );
    const synced = context?.git?.headSha;
    if (!existing && synced) {
      throw new NonRetriableError(branchGone(job.branch));
    }
    if (existing && existing.sha !== synced) {
      throw new NonRetriableError(PULL_FIRST_MESSAGE);
    }
    const staged = new Set(operation.paths);
    // Files staged in part are committed as staged, not as they are now.
    const parts = await convex.query(api.git.readStaged, {
      internalKey,
      projectId,
      paths: operation.paths,
    });
    const outdated = parts.find((part) => part.stale);
    if (outdated) {
      throw new NonRetriableError(
        `What you staged in ${outdated.path} is out of date. Stage it again.`,
      );
    }
    const inParts = new Set(parts.map((part) => part.path));
    const partial = parts.filter((part) => part.changed).map((p) => p.path);
    const changes = (context?.changes ?? []).filter(
      (change) => staged.has(change.path) && !inParts.has(change.path),
    );
    if (changes.length === 0 && partial.length === 0) {
      throw new NonRetriableError("There are no changes to commit.");
    }
    // The first push to a repository that was connected while empty.
    const head =
      existing ??
      (await github(() => createMissingBranch(octokit, target, job.branch)));
    return {
      head,
      partial,
      upload: changes
        .filter((change) => change.kind !== "deleted")
        .map((change) => change.path),
      deleted: changes
        .filter((change) => change.kind === "deleted")
        .map((change) => change.path),
    };
  });

  const blobs: PushedBlob[] = [];
  const batches = chunk(plan.upload, PUSH_FILES_PER_STEP);
  for (const [index, paths] of batches.entries()) {
    const created = await step.run(
      `push-blobs-${index + 1}-of-${batches.length}`,
      async () => {
        const files = await convex.query(api.git.readFiles, {
          internalKey,
          projectId,
          paths,
        });
        if (files.length < paths.length) {
          // Never commit a partial change set: the file was deleted mid-push.
          throw new NonRetriableError(
            "Some files changed while pushing. Review your changes and try again.",
          );
        }
        return await Promise.all(
          files.map(async (file) => ({
            path: file.path,
            blobSha: await github(() => createBlob(octokit, target, file)),
            fileUpdatedAt: file.updatedAt,
            fileId: file.fileId,
          })),
        );
      },
    );
    blobs.push(...created);
  }

  if (plan.partial.length > 0) {
    const created = await step.run("push-staged-parts", async () => {
      const parts = await convex.query(api.git.readStaged, {
        internalKey,
        projectId,
        paths: plan.partial,
      });
      if (parts.length < plan.partial.length || parts.some((p) => p.stale)) {
        throw new NonRetriableError(
          "What you staged changed while pushing. Review your changes and try again.",
        );
      }
      return await Promise.all(
        parts.map(async ({ path, content, fileId }) => ({
          path,
          blobSha: await github(() =>
            createBlob(octokit, target, { content, storageUrl: null }),
          ),
          // Older than any write: the rest of the file stays a change.
          fileUpdatedAt: 0,
          fileId,
        })),
      );
    });
    blobs.push(...created);
  }

  const commitSha = await commitTree(job, {
    head: plan.head,
    message: operation.message,
    blobs,
    deleted: plan.deleted,
    replaceTree: false,
  });
  await recordPushed(job, [
    ...blobs,
    ...plan.deleted.map((path) => ({ path, deleted: true as const })),
  ]);
  await step.run("finish-push", () => finish(job, commitSha));
};

const publish = async (
  job: SyncJob,
  operation: Extract<SyncOperation, { kind: "publish" }>,
) => {
  const { step, octokit, target, internalKey, projectId } = job;
  const head = await step.run("resolve-head", () =>
    github(
      async () =>
        (await getBranchHead(octokit, target, job.branch)) ??
        (await createMissingBranch(octokit, target, job.branch)),
    ),
  );

  const blobs: PushedBlob[] = [];
  const leftOut: string[] = [];
  let cursor: string | null = null;
  for (let index = 1; ; index++) {
    const page = await step.run(`publish-blobs-${index}`, async () => {
      const { files, isDone, continueCursor } = await convex.query(
        api.git.listFilesPage,
        {
          internalKey,
          projectId,
          paginationOpts: { ...PUBLISH_PAGE, cursor },
        },
      );
      // The user picks files on later pushes; nobody was asked about these.
      const secrets = files
        .map((file) => file.path)
        .filter((path) => isSecretFile(path));
      const created = await Promise.all(
        files
          .filter((file) => !isSecretFile(file.path))
          .map(async (file) => ({
            path: file.path,
            blobSha: await github(() => createBlob(octokit, target, file)),
            fileUpdatedAt: file.updatedAt,
            fileId: file.fileId,
          })),
      );
      return { created, secrets, isDone, continueCursor };
    });
    blobs.push(...page.created);
    leftOut.push(...page.secrets);
    if (page.isDone) break;
    cursor = page.continueCursor;
  }
  if (blobs.length === 0) {
    throw new NonRetriableError("This project has no files to push.");
  }

  const commitSha = await commitTree(job, {
    head,
    message: operation.message,
    blobs,
    replaceTree: true,
  });
  await clearAll(job, "baseline");
  await recordPushed(job, blobs);
  await step.run("finish-publish", () =>
    finish(job, commitSha, describeSecrets(leftOut)),
  );
};

/** Every push and pull: one job per project at a time. */
export const gitSync = inngest.createFunction(
  {
    id: "git-sync",
    triggers: [gitSyncRequested],
    retries: 2,
    concurrency: { key: "event.data.projectId", limit: 1 },
    onFailure: async ({ event, error, step }) => {
      const original = event.data.event;
      if (!gitSyncRequested.is(original)) return;
      const { projectId, operation } = original.data;
      const message = safeErrorMessage(error);
      await step.run("mark-failed", async () => {
        const internalKey = getInternalKey();
        await convex.mutation(api.git.failSync, {
          internalKey,
          projectId,
          error: message,
        });
        if (operation.kind === "pull" && operation.importing) {
          await convex.mutation(api.github.setImportStatus, {
            internalKey,
            projectId,
            status: "failed",
            error: message,
          });
        }
      });
    },
  },
  async ({ event, step }) => {
    const { projectId, userId, access, operation } = event.data;
    const internalKey = getInternalKey();

    const octokit = await getSyncOctokit(userId, access);
    if (!octokit) throw new NonRetriableError(getConnectGithubMessage());

    const link = await step.run("load-link", async () => {
      const project = await convex.query(api.github.getProject, {
        internalKey,
        projectId,
      });
      return project?.git
        ? {
            owner: project.git.owner,
            repo: project.git.repo,
            branch: project.git.branch,
            headSha: project.git.headSha,
          }
        : null;
    });
    if (!link) {
      throw new NonRetriableError(
        "This project isn't connected to a repository.",
      );
    }

    const job: SyncJob = {
      step,
      octokit,
      projectId,
      target: { owner: link.owner, repo: link.repo },
      branch: link.branch,
      headSha: link.headSha,
      internalKey,
    };
    if (operation.kind === "pull") await pull(job, operation);
    else if (operation.kind === "push") await push(job, operation);
    else await publish(job, operation);
    return { projectId, operation: operation.kind };
  },
);
