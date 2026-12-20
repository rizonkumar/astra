/**
 * Review and undo for agent runs. Each run's checkpoints hold every path it
 * touched as it was before the run; the current file is the "after" side.
 */
import { ConvexError, v } from "convex/values";

import {
  diffLines,
  diffStats,
  hunksBetween,
  spliceLines,
  splitLines,
} from "../src/lib/diff";
import type { Doc, Id } from "./_generated/dataModel";
import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { revertCheckpoints } from "./lib/checkpoints";
import { touchProject } from "./lib/files";
import { verifyProjectAccess } from "./lib/guards";
import { normalizePath, resolvePath } from "./lib/paths";
import { recordVersion } from "./lib/versions";

/** Files listed for one run; runs rarely touch more. */
const MAX_FILES_PER_RUN = 200;
/** Each side of a diff is capped so a huge file can't blow the query limits. */
const MAX_DIFF_CHARS = 200_000;

const getOwnedMessage = async (ctx: QueryCtx, messageId: Id<"messages">) => {
  const message = await ctx.db.get(messageId);
  if (!message) throw new ConvexError("Reply not found");
  await verifyProjectAccess(ctx, message.projectId);
  return message;
};

const getOwnedCheckpoint = async (
  ctx: QueryCtx,
  checkpointId: Id<"checkpoints">,
) => {
  const checkpoint = await ctx.db.get(checkpointId);
  if (!checkpoint) throw new ConvexError("Change not found");
  await verifyProjectAccess(ctx, checkpoint.projectId);
  return checkpoint;
};

const fileCheckpoints = (ctx: QueryCtx, messageId: Id<"messages">) =>
  ctx.db
    .query("checkpoints")
    .withIndex("by_message", (q) => q.eq("messageId", messageId))
    .take(MAX_FILES_PER_RUN)
    .then((all) => all.filter((c) => !c.isFolder));

const assertNotRunning = (message: Doc<"messages">) => {
  if (message.status === "processing") {
    throw new ConvexError(
      "The agent is still working on this reply. Stop it or wait for it to finish first.",
    );
  }
};

/** added / modified / deleted, judged from the snapshot and the current file. */
const changeKind = (
  existedBefore: boolean,
  existsNow: boolean,
): "added" | "modified" | "deleted" =>
  !existedBefore ? "added" : existsNow ? "modified" : "deleted";

/** Line counts and hunks are only computed for files small enough to diff cheaply. */
const MAX_STATS_CHARS = 60_000;

/** What counts as reviewed: `before` plus every hunk the user kept. */
const reviewBaseOf = (checkpoint: Doc<"checkpoints">) =>
  checkpoint.reviewBase ?? checkpoint.before ?? "";

/**
 * Hunks still waiting for review: the diff from the reviewed content to the
 * file now. A created or deleted file is one hunk; null when too big to diff.
 */
const pendingHunks = (
  checkpoint: Doc<"checkpoints">,
  after: string | undefined,
): number | null => {
  if (checkpoint.status !== "pending") return 0;
  if (after === undefined) return 1;
  const base = reviewBaseOf(checkpoint);
  if (base.length + after.length > MAX_STATS_CHARS) return null;
  return hunksBetween(base, after).length;
};

export type HunkCounts = {
  /** Null when the file is too large to split into hunks. */
  pending: number | null;
  kept: number;
  undone: number;
};

const hunkCounts = (
  checkpoint: Doc<"checkpoints">,
  after: string | undefined,
): HunkCounts => ({
  pending: pendingHunks(checkpoint, after),
  kept: checkpoint.keptHunks ?? 0,
  undone: checkpoint.undoneHunks ?? 0,
});

/** The file's text now; undefined when it is gone (or binary). */
const currentText = async (ctx: QueryCtx, checkpoint: Doc<"checkpoints">) => {
  const node = await resolvePath(ctx, checkpoint.projectId, checkpoint.path);
  return node?.type === "file" && !node.storageId
    ? { node, text: node.content ?? "" }
    : { node: null, text: undefined };
};

/**
 * Files a run changed, without contents (diffs load per file with `getDiff`).
 * Sorted by path.
 */
export const listByMessage = query({
  args: { messageId: v.id("messages") },
  handler: async (ctx, args) => {
    const message = await getOwnedMessage(ctx, args.messageId);
    const checkpoints = await fileCheckpoints(ctx, message._id);

    const files = await Promise.all(
      checkpoints.map(async (checkpoint) => {
        const current = await resolvePath(
          ctx,
          checkpoint.projectId,
          checkpoint.path,
        );
        const existsNow = current?.type === "file";
        return {
          _id: checkpoint._id,
          path: checkpoint.path,
          status: checkpoint.status,
          kind: changeKind(checkpoint.existedBefore, existsNow),
          hunks: hunkCounts(
            checkpoint,
            existsNow && !current.storageId
              ? (current.content ?? "")
              : undefined,
          ),
          unchanged:
            checkpoint.existedBefore === existsNow &&
            (checkpoint.before ?? "") === (current?.content ?? ""),
        };
      }),
    );

    return {
      running: message.status === "processing",
      files: files
        .filter((file) => !(file.unchanged && file.status === "pending"))
        .sort((a, b) => a.path.localeCompare(b.path)),
    };
  },
});

const MAX_STATS_CHECKPOINTS = 300;

const lineStats = (before: string | undefined, after: string | undefined) => {
  if ((before?.length ?? 0) + (after?.length ?? 0) > MAX_STATS_CHARS) {
    return null;
  }
  return diffStats(diffLines(splitLines(before), splitLines(after)));
};

/**
 * Every file each reply in a conversation changed, with +/- line counts, for
 * the changed-files card under each turn. Keyed by reply id; files by path.
 */
export const filesByConversation = query({
  args: { conversationId: v.id("conversations") },
  handler: async (ctx, args) => {
    const conversation = await ctx.db.get(args.conversationId);
    if (!conversation) return {};
    await verifyProjectAccess(ctx, conversation.projectId);

    const checkpoints = await ctx.db
      .query("checkpoints")
      .withIndex("by_conversation", (q) =>
        q.eq("conversationId", args.conversationId),
      )
      .order("desc")
      .take(MAX_STATS_CHECKPOINTS);

    const byMessage: Record<
      string,
      {
        _id: Id<"checkpoints">;
        path: string;
        status: Doc<"checkpoints">["status"];
        kind: "added" | "modified" | "deleted";
        added: number | null;
        removed: number | null;
        hunks: HunkCounts;
      }[]
    > = {};

    for (const checkpoint of checkpoints) {
      if (checkpoint.isFolder) continue;
      const current = await resolvePath(
        ctx,
        checkpoint.projectId,
        checkpoint.path,
      );
      const existsNow = current?.type === "file";
      const before = checkpoint.existedBefore
        ? (checkpoint.before ?? "")
        : undefined;
      const after = existsNow ? (current.content ?? "") : undefined;
      // A reverted file is back to `before`; nothing left to count.
      const stats =
        checkpoint.status === "reverted" ? null : lineStats(before, after);
      if (
        checkpoint.status === "pending" &&
        checkpoint.existedBefore === existsNow &&
        before === after
      ) {
        continue;
      }
      (byMessage[checkpoint.messageId] ??= []).push({
        _id: checkpoint._id,
        path: checkpoint.path,
        status: checkpoint.status,
        kind: changeKind(checkpoint.existedBefore, existsNow),
        added: stats?.added ?? null,
        removed: stats?.removed ?? null,
        hunks: hunkCounts(checkpoint, after),
      });
    }
    for (const files of Object.values(byMessage)) {
      files.sort((a, b) => a.path.localeCompare(b.path));
    }
    return byMessage;
  },
});

/** Replies in a conversation that changed files, newest first. */
export const runsByConversation = query({
  args: { conversationId: v.id("conversations") },
  handler: async (ctx, args) => {
    const conversation = await ctx.db.get(args.conversationId);
    if (!conversation) return [];
    await verifyProjectAccess(ctx, conversation.projectId);

    const checkpoints = await ctx.db
      .query("checkpoints")
      .withIndex("by_conversation", (q) =>
        q.eq("conversationId", args.conversationId),
      )
      .order("desc")
      .take(1000);

    const runs = new Map<
      Id<"messages">,
      { messageId: Id<"messages">; files: number; pending: number }
    >();
    for (const checkpoint of checkpoints) {
      if (checkpoint.isFolder) continue;
      const run = runs.get(checkpoint.messageId) ?? {
        messageId: checkpoint.messageId,
        files: 0,
        pending: 0,
      };
      run.files += 1;
      if (checkpoint.status === "pending") run.pending += 1;
      runs.set(checkpoint.messageId, run);
    }
    return [...runs.values()];
  },
});

const capped = (text: string | undefined) =>
  text === undefined
    ? { text: undefined, truncated: false }
    : text.length > MAX_DIFF_CHARS
      ? { text: text.slice(0, MAX_DIFF_CHARS), truncated: true }
      : { text, truncated: false };

/** Before/after contents for one changed file (size-capped). */
export const getDiff = query({
  args: { checkpointId: v.id("checkpoints") },
  handler: async (ctx, args) => {
    const checkpoint = await getOwnedCheckpoint(ctx, args.checkpointId);
    const current = await resolvePath(
      ctx,
      checkpoint.projectId,
      checkpoint.path,
    );
    const before = capped(
      checkpoint.existedBefore ? checkpoint.before : undefined,
    );
    const after = capped(
      current?.type === "file" && !current.storageId
        ? (current.content ?? "")
        : undefined,
    );
    const base = capped(
      checkpoint.existedBefore || checkpoint.reviewBase !== undefined
        ? reviewBaseOf(checkpoint)
        : undefined,
    );
    return {
      path: checkpoint.path,
      status: checkpoint.status,
      existedBefore: checkpoint.existedBefore,
      before: before.text,
      /** Reviewed content: `before` plus kept hunks (pending diffs start here). */
      base: base.text,
      after: after.text,
      kept: checkpoint.keptHunks ?? 0,
      undone: checkpoint.undoneHunks ?? 0,
      running:
        (await ctx.db.get(checkpoint.messageId))?.status === "processing",
      truncated: before.truncated || after.truncated || base.truncated,
    };
  },
});

/** Resolves a project path to a file id, e.g. to open it in the editor. */
export const findFile = query({
  args: { projectId: v.id("projects"), path: v.string() },
  handler: async (ctx, args) => {
    await verifyProjectAccess(ctx, args.projectId);
    const file = await resolvePath(
      ctx,
      args.projectId,
      normalizePath(args.path),
    );
    return file?.type === "file" ? file._id : null;
  },
});

/** Adds the file's still-pending hunks to its kept or undone count. */
const countResolved = async (
  ctx: QueryCtx,
  checkpoint: Doc<"checkpoints">,
  as: "keptHunks" | "undoneHunks",
) => {
  const { text } = await currentText(ctx, checkpoint);
  const pending = pendingHunks(checkpoint, text) ?? 1;
  return { [as]: (checkpoint[as] ?? 0) + pending };
};

/** Undoes every hunk of a file still pending; hunks already kept stay. */
const undoPending = async (
  ctx: MutationCtx,
  checkpoints: Doc<"checkpoints">[],
) => {
  const counts = await Promise.all(
    checkpoints.map((c) => countResolved(ctx, c, "undoneHunks")),
  );
  await revertCheckpoints(ctx, checkpoints, { keepReviewed: true });
  await Promise.all(
    checkpoints.map((c, index) => ctx.db.patch(c._id, counts[index])),
  );
};

const keepPending = async (
  ctx: MutationCtx,
  checkpoints: Doc<"checkpoints">[],
) => {
  const now = Date.now();
  await Promise.all(
    checkpoints.map(async (c) =>
      ctx.db.patch(c._id, {
        ...(await countResolved(ctx, c, "keptHunks")),
        status: "accepted",
        updatedAt: now,
      }),
    ),
  );
};

export const revertFile = mutation({
  args: { checkpointId: v.id("checkpoints") },
  handler: async (ctx, args) => {
    const checkpoint = await getOwnedCheckpoint(ctx, args.checkpointId);
    const message = await getOwnedMessage(ctx, checkpoint.messageId);
    assertNotRunning(message);
    if (checkpoint.status !== "pending") return;

    await undoPending(ctx, [checkpoint]);
    await touchProject(ctx, checkpoint.projectId);
  },
});

/** Reverts every file the run changed that is still pending review. */
export const revertRun = mutation({
  args: { messageId: v.id("messages") },
  handler: async (ctx, args) => {
    const message = await getOwnedMessage(ctx, args.messageId);
    assertNotRunning(message);

    const pending = await ctx.db
      .query("checkpoints")
      .withIndex("by_message", (q) => q.eq("messageId", message._id))
      .take(MAX_FILES_PER_RUN)
      .then((all) => all.filter((c) => c.status === "pending"));
    if (pending.length === 0) return;

    await undoPending(ctx, pending);
    await touchProject(ctx, message.projectId);
  },
});

export const acceptFile = mutation({
  args: { checkpointId: v.id("checkpoints") },
  handler: async (ctx, args) => {
    const checkpoint = await getOwnedCheckpoint(ctx, args.checkpointId);
    if (checkpoint.status !== "pending") return;
    await keepPending(ctx, [checkpoint]);
  },
});

export const acceptRun = mutation({
  args: { messageId: v.id("messages") },
  handler: async (ctx, args) => {
    const message = await getOwnedMessage(ctx, args.messageId);
    const checkpoints = await ctx.db
      .query("checkpoints")
      .withIndex("by_message", (q) => q.eq("messageId", message._id))
      .take(MAX_FILES_PER_RUN);
    await keepPending(
      ctx,
      checkpoints.filter((c) => c.status === "pending" && !c.isFolder),
    );
    // Folder entries have nothing to review; close them with the run.
    const now = Date.now();
    await Promise.all(
      checkpoints
        .filter((c) => c.status === "pending" && c.isFolder)
        .map((c) =>
          ctx.db.patch(c._id, { status: "accepted", updatedAt: now }),
        ),
    );
  },
});

/* ───────────────────────────── per-hunk review ───────────────────────────── */

/** One hunk as the client saw it: base lines at `oldStart` → file lines at `newStart`. */
const hunkArgs = {
  checkpointId: v.id("checkpoints"),
  oldStart: v.number(),
  oldLines: v.array(v.string()),
  newStart: v.number(),
  newLines: v.array(v.string()),
};

const MOVED =
  "This change no longer matches the file. The review has been refreshed; try again.";

const getReviewable = async (
  ctx: QueryCtx,
  checkpointId: Id<"checkpoints">,
) => {
  const checkpoint = await getOwnedCheckpoint(ctx, checkpointId);
  if (checkpoint.isFolder) throw new ConvexError("Folders have no hunks");
  if (checkpoint.status !== "pending") {
    throw new ConvexError("This file has already been reviewed.");
  }
  assertNotRunning(await getOwnedMessage(ctx, checkpoint.messageId));
  return checkpoint;
};

/** Closes the file's review once no hunk is left between base and file. */
const settledStatus = (
  checkpoint: Doc<"checkpoints">,
  base: string,
  after: string | undefined,
) =>
  after !== undefined && hunksBetween(base, after).length === 0
    ? {
        status:
          base === (checkpoint.before ?? "") && checkpoint.existedBefore
            ? ("reverted" as const)
            : ("accepted" as const),
      }
    : {};

/**
 * A file the run created whose every line was undone goes away, as a
 * file-level Undo would do, instead of staying as an empty file.
 */
const removeIfEmptied = async (
  ctx: MutationCtx,
  checkpoint: Doc<"checkpoints">,
  text: string | undefined,
  undone: number,
) => {
  if (checkpoint.existedBefore || checkpoint.reviewBase || text !== "") {
    return false;
  }
  await revertCheckpoints(ctx, [checkpoint]);
  await ctx.db.patch(checkpoint._id, { undoneHunks: undone });
  await touchProject(ctx, checkpoint.projectId);
  return true;
};

/**
 * Keeps one hunk: it becomes part of the reviewed content, so it no longer
 * shows as a change. The file itself is not touched.
 */
export const keepHunk = mutation({
  args: hunkArgs,
  handler: async (ctx, args) => {
    const checkpoint = await getReviewable(ctx, args.checkpointId);
    const next = spliceLines(
      splitLines(reviewBaseOf(checkpoint)),
      args.oldStart,
      args.oldLines,
      args.newLines,
    );
    if (!next) throw new ConvexError(MOVED);
    const base = next.join("\n");
    const { text } = await currentText(ctx, checkpoint);
    await ctx.db.patch(checkpoint._id, {
      reviewBase: base,
      keptHunks: (checkpoint.keptHunks ?? 0) + 1,
      ...settledStatus(checkpoint, base, text),
      updatedAt: Date.now(),
    });
  },
});

/**
 * Undoes one hunk in the file: only those lines go back to the reviewed
 * content, so edits elsewhere in the file stay. Saved like an editor save.
 */
export const undoHunk = mutation({
  args: hunkArgs,
  handler: async (ctx, args) => {
    const checkpoint = await getReviewable(ctx, args.checkpointId);
    const { node, text } = await currentText(ctx, checkpoint);
    if (!node || text === undefined) throw new ConvexError(MOVED);
    const next = spliceLines(
      splitLines(text),
      args.newStart,
      args.newLines,
      args.oldLines,
    );
    if (!next) throw new ConvexError(MOVED);
    const content = next.join("\n");

    await recordVersion(ctx, node, content, "user");
    const now = Date.now();
    await ctx.db.patch(node._id, { content, updatedAt: now });
    await touchProject(ctx, node.projectId, now);
    const undone = (checkpoint.undoneHunks ?? 0) + 1;
    if (await removeIfEmptied(ctx, checkpoint, content, undone)) return;
    await ctx.db.patch(checkpoint._id, {
      undoneHunks: undone,
      ...settledStatus(checkpoint, reviewBaseOf(checkpoint), content),
      updatedAt: now,
    });
  },
});

/**
 * The editor undoes a hunk itself (one undoable edit, saved by autosave) and
 * then reports it here, once the save has landed, to count it.
 */
export const noteHunkUndone = mutation({
  args: { checkpointId: v.id("checkpoints"), count: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const checkpoint = await getOwnedCheckpoint(ctx, args.checkpointId);
    if (checkpoint.status !== "pending") return;
    const { text } = await currentText(ctx, checkpoint);
    const undone = (checkpoint.undoneHunks ?? 0) + Math.max(1, args.count ?? 1);
    if (await removeIfEmptied(ctx, checkpoint, text, undone)) return;
    await ctx.db.patch(checkpoint._id, {
      undoneHunks: undone,
      ...settledStatus(checkpoint, reviewBaseOf(checkpoint), text),
      updatedAt: Date.now(),
    });
  },
});

const filePath = async (ctx: QueryCtx, file: Doc<"files">) => {
  const names: string[] = [];
  let current: Doc<"files"> | null = file;
  while (current) {
    names.unshift(current.name);
    current = current.parentId ? await ctx.db.get(current.parentId) : null;
  }
  return names.join("/");
};

const pendingInProject = (ctx: QueryCtx, projectId: Id<"projects">) =>
  ctx.db
    .query("checkpoints")
    .withIndex("by_project_status", (q) =>
      q.eq("projectId", projectId).eq("status", "pending"),
    )
    .order("desc")
    .take(MAX_FILES_PER_RUN)
    .then((all) => all.filter((c) => !c.isFolder));

/**
 * The newest unreviewed agent change to a file, for the editor's inline
 * review: the reviewed content to diff the editor's text against.
 */
export const reviewForFile = query({
  args: { fileId: v.id("files") },
  handler: async (ctx, args) => {
    const file = await ctx.db.get(args.fileId);
    if (!file || file.type !== "file" || file.storageId) return null;
    await verifyProjectAccess(ctx, file.projectId);
    const path = await filePath(ctx, file);
    // The newest run that still differs from the file (a run that rewrote
    // the file with the same text leaves nothing to review).
    const content = file.content ?? "";
    const checkpoint = (await pendingInProject(ctx, file.projectId)).find(
      (c) => c.path === path && reviewBaseOf(c) !== content,
    );
    if (!checkpoint) return null;
    const base = reviewBaseOf(checkpoint);
    if (base.length > MAX_DIFF_CHARS) return null;
    const message = await ctx.db.get(checkpoint.messageId);
    return {
      checkpointId: checkpoint._id,
      messageId: checkpoint.messageId,
      conversationId: checkpoint.conversationId,
      path,
      base,
      createdFile: !checkpoint.existedBefore,
      kept: checkpoint.keptHunks ?? 0,
      undone: checkpoint.undoneHunks ?? 0,
      running: message?.status === "processing",
    };
  },
});

/** Files in a project with agent changes still to review, by path. */
export const pendingFiles = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    await verifyProjectAccess(ctx, args.projectId);
    const seen = new Set<string>();
    const files: { path: string; fileId: Id<"files"> }[] = [];
    for (const checkpoint of await pendingInProject(ctx, args.projectId)) {
      if (seen.has(checkpoint.path)) continue;
      seen.add(checkpoint.path);
      const { node, text } = await currentText(ctx, checkpoint);
      if (!node || text === reviewBaseOf(checkpoint)) continue;
      files.push({ path: checkpoint.path, fileId: node._id });
    }
    return files.sort((a, b) => a.path.localeCompare(b.path));
  },
});
