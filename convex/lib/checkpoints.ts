/**
 * Checkpoints: the state of every path an agent run touched, captured right
 * before its first change, so the run can be reviewed as diffs and reverted.
 */
import type { Doc, Id } from "../_generated/dataModel";
import { internal } from "../_generated/api";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { sizeOf } from "./batches";
import { takeFromTrash, trashTree } from "./fileTrash";
import { hasChildren } from "./files";
import {
  binaryNotChangeable,
  binaryNotMovable,
  collectTree,
  ensureFolder,
  fail,
  pathDepth,
  resolvePath,
  splitPath,
  type FileDoc,
} from "./paths";
import { fingerprint, type RevertStep } from "./revertUndo";

/** Identifies the agent run making a change. */
export interface RunRef {
  messageId: Id<"messages">;
  runId: string;
}

/**
 * The reply a write belongs to, if it is still running for this run in this
 * project. Writes from stopped or superseded runs are rejected.
 */
export const requireActiveRun = async (
  ctx: QueryCtx,
  projectId: Id<"projects">,
  run: RunRef,
) => {
  const message = await ctx.db.get(run.messageId);
  if (
    !message ||
    message.projectId !== projectId ||
    message.status !== "processing" ||
    message.runId !== run.runId
  ) {
    return fail("This agent run was stopped. No files were changed.");
  }
  return message;
};

const findCheckpoint = (
  ctx: QueryCtx,
  messageId: Id<"messages">,
  path: string,
) =>
  ctx.db
    .query("checkpoints")
    .withIndex("by_message_path", (q) =>
      q.eq("messageId", messageId).eq("path", path),
    )
    .first();

/**
 * Records `path` as it is now, unless this run already recorded it. `file` is
 * the current node at `path` (null when it does not exist yet, in which case
 * `kind` says what is about to be created there).
 */
const recordPath = async (
  ctx: MutationCtx,
  message: Doc<"messages">,
  path: string,
  file: FileDoc | null,
  kind: FileDoc["type"],
) => {
  const isFolder = (file?.type ?? kind) === "folder";
  const existing = await findCheckpoint(ctx, message._id, path);
  if (existing) {
    const reviewed = existing.status !== "pending";
    if (!reviewed && existing.finalContent === undefined) return;
    // An earlier attempt of this reply changed the path, and the retry does
    // again: review starts over. What was undone starts from the file now;
    // the rest still goes back to what it was before the first attempt.
    await ctx.db.patch(existing._id, {
      ...(existing.status === "reverted" && {
        before: file && !isFolder ? (file.content ?? "") : undefined,
        existedBefore: file !== null,
        isFolder: isFolder || undefined,
      }),
      status: "pending",
      finalContent: undefined,
      keptIds: undefined,
      keptHunks: undefined,
      undoneHunks: undefined,
      updatedAt: Date.now(),
    });
    return;
  }
  await ctx.db.insert("checkpoints", {
    projectId: message.projectId,
    conversationId: message.conversationId,
    messageId: message._id,
    path,
    before: file && !isFolder ? (file.content ?? "") : undefined,
    existedBefore: file !== null,
    ...(isFolder && { isFolder: true }),
    status: "pending",
    updatedAt: Date.now(),
  });
};

/** A Convex document holds 1 MiB; this leaves room for a row's other fields. */
const MAX_ROW_TEXT_BYTES = 1_000_000;
/** Bytes of snapshots and files sealed at once; the rest follows by itself. */
const SEAL_BYTES = 1024 * 1024;

/** Whether these texts can be stored in one document. */
export const fitsInRow = (...texts: (string | null | undefined)[]) =>
  texts.reduce((bytes, text) => bytes + (text ? sizeOf(text) : 0), 0) <=
  MAX_ROW_TEXT_BYTES;

/**
 * Records every file as the run left it, once the run stops for any reason.
 * Review then compares the file before the run with this, so what the user
 * types afterwards is never counted as the agent's change. A file too large
 * to keep twice stays without it, and is compared with the file now.
 */
export const sealRun = async (
  ctx: MutationCtx,
  messageId: Id<"messages">,
  after = 0,
) => {
  const checkpoints = ctx.db
    .query("checkpoints")
    .withIndex("by_message", (q) =>
      q.eq("messageId", messageId).gt("_creationTime", after),
    );
  let bytes = 0;
  for await (const checkpoint of checkpoints) {
    if (checkpoint.isFolder || checkpoint.finalContent !== undefined) continue;
    const node = await resolvePath(ctx, checkpoint.projectId, checkpoint.path);
    // An image the run saved has no text to compare, but it is there.
    const finalContent = node?.type === "file" ? (node.content ?? "") : null;
    if (fitsInRow(checkpoint.before, finalContent)) {
      await ctx.db.patch(checkpoint._id, { finalContent });
    }
    bytes += sizeOf(checkpoint) + sizeOf(finalContent);
    if (bytes >= SEAL_BYTES) {
      await ctx.scheduler.runAfter(0, internal.runs.sealRest, {
        messageId,
        after: checkpoint._creationTime,
      });
      return;
    }
  }
};

/** Snapshot before creating or editing the file/folder at `path`. */
export const snapshotPath = async (
  ctx: MutationCtx,
  message: Doc<"messages">,
  path: string,
  kind: FileDoc["type"],
) => {
  const file = await resolvePath(ctx, message.projectId, path);
  if (file?.storageId) {
    fail(binaryNotChangeable(path));
  }
  await recordPath(ctx, message, path, file, kind);
};

const assertNoBinaries = (entries: { file: FileDoc; path: string }[]) => {
  const binary = entries.find((entry) => entry.file.storageId);
  if (binary) {
    fail(binaryNotMovable(binary.path));
  }
};

/** Snapshot before deleting `file` (and, for folders, everything inside). */
export const snapshotDeletion = async (
  ctx: MutationCtx,
  message: Doc<"messages">,
  file: FileDoc,
  path: string,
) => {
  const entries = await collectTree(ctx, file, path);
  assertNoBinaries(entries);
  for (const entry of entries) {
    await recordPath(ctx, message, entry.path, entry.file, entry.file.type);
  }
};

/** Snapshot both sides of a rename: old paths existed, new paths did not. */
export const snapshotRename = async (
  ctx: MutationCtx,
  message: Doc<"messages">,
  file: FileDoc,
  fromPath: string,
  toPath: string,
) => {
  const entries = await collectTree(ctx, file, fromPath);
  assertNoBinaries(entries);
  for (const entry of entries) {
    await recordPath(ctx, message, entry.path, entry.file, entry.file.type);
    const movedTo = toPath + entry.path.slice(fromPath.length);
    await recordPath(ctx, message, movedTo, null, entry.file.type);
  }
};

/** Removes what the run created at a path that did not exist before. */
const removeCreated = async (
  ctx: MutationCtx,
  checkpoint: Doc<"checkpoints">,
  log: RevertStep[],
) => {
  const node = await resolvePath(ctx, checkpoint.projectId, checkpoint.path);
  if (!node) return;
  if (node.type === "folder") {
    // Only folders the run created and that are now empty; never user files.
    if (checkpoint.isFolder && !(await hasChildren(ctx, node))) {
      await ctx.db.delete(node._id);
      log.push({ kind: "folderRemoved", path: checkpoint.path });
    }
    return;
  }
  if (!checkpoint.isFolder) {
    log.push({ kind: "removed", trashId: await trashTree(ctx, node) });
  }
};

/**
 * `ensureFolder` for a revert: folders that were deleted come out of the trash,
 * and the ones made are recorded for an undo.
 */
const restoreFolder = async (
  ctx: MutationCtx,
  projectId: Id<"projects">,
  path: string | null,
  messageId: Id<"messages">,
  log: RevertStep[],
) => {
  const made: string[] = [];
  const id = await ensureFolder(ctx, projectId, path, async (folder) => {
    made.push(folder);
  });
  for (const folder of made) {
    await takeFromTrash(ctx, projectId, folder, "folder", undefined, messageId);
    const node = await resolvePath(ctx, projectId, folder);
    if (node) log.push({ kind: "folderAdded", fileId: node._id });
  }
  return id;
};

/** Puts back what was at a path before the run. */
const restoreExisting = async (
  ctx: MutationCtx,
  checkpoint: Doc<"checkpoints">,
  log: RevertStep[],
) => {
  const { projectId, path, messageId } = checkpoint;
  if (checkpoint.isFolder) {
    await restoreFolder(ctx, projectId, path, messageId, log);
    return;
  }

  const content = checkpoint.before ?? "";
  const node = await resolvePath(ctx, projectId, path);
  if (node?.type === "folder") {
    fail(`Can't restore "${path}": a folder now exists at that path.`);
  }
  // An image put there since goes to the trash; the text gets its own file.
  if (node?.storageId) {
    log.push({ kind: "removed", trashId: await trashTree(ctx, node) });
  } else if (node) {
    if (node.content !== content) {
      await ctx.db.patch(node._id, { content, updatedAt: Date.now() });
      log.push({
        kind: "text",
        fileId: node._id,
        content: node.content ?? "",
        left: await fingerprint(content),
      });
    }
    return;
  }

  const { parentPath, name } = splitPath(path);
  const parentId = await restoreFolder(
    ctx,
    projectId,
    parentPath,
    messageId,
    log,
  );
  // A file the run deleted comes back with its history.
  const taken = await takeFromTrash(
    ctx,
    projectId,
    path,
    "file",
    parentId,
    messageId,
    content,
  );
  const fileId =
    taken ??
    (await ctx.db.insert("files", {
      projectId,
      parentId,
      name,
      type: "file",
      content,
      updatedAt: Date.now(),
    }));
  log.push({
    kind: "restored",
    fileId,
    left: await fingerprint(content),
    ...(taken && { messageId }),
  });
};

/**
 * Reverts checkpoints in a safe order: first remove what the run created
 * (files, then folders deepest first), then restore what existed (shallowest
 * first, recreating missing parents). Runs in one transaction, so a conflict
 * leaves everything untouched. `log` collects what was done, for an undo.
 */
export const revertCheckpoints = async (
  ctx: MutationCtx,
  checkpoints: Doc<"checkpoints">[],
  log: RevertStep[] = [],
) => {
  const created = checkpoints
    .filter((c) => !c.existedBefore)
    .sort(
      (a, b) =>
        Number(a.isFolder ?? false) - Number(b.isFolder ?? false) ||
        pathDepth(b.path) - pathDepth(a.path),
    );
  const existed = checkpoints
    .filter((c) => c.existedBefore)
    .sort((a, b) => pathDepth(a.path) - pathDepth(b.path));

  for (const checkpoint of created) await removeCreated(ctx, checkpoint, log);
  for (const checkpoint of existed) await restoreExisting(ctx, checkpoint, log);

  const now = Date.now();
  await Promise.all(
    checkpoints.map((c) =>
      ctx.db.patch(c._id, { status: "reverted", updatedAt: now }),
    ),
  );
};
