/**
 * Review and undo for agent runs. Each run's checkpoints hold every path it
 * touched as it was before the run and as the run left it; the run's hunks
 * are the difference between the two (see `src/lib/review.ts`).
 */
import { ConvexError, v } from "convex/values";

import { diffLines, diffStats, splitLines } from "../src/lib/diff";
import {
  countHunks,
  diffVersion,
  EDITED_MESSAGE,
  isOpen,
  locateHunks,
  runHunks,
  undoInText,
  undoPendingInText,
  type AgentHunk,
} from "../src/lib/review";
import type { Doc, Id } from "./_generated/dataModel";
import {
  internalMutation,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { sizeOf, takeBatch } from "./lib/batches";
import { fitsInRow, revertCheckpoints } from "./lib/checkpoints";
import { touchProject } from "./lib/files";
import {
  getLiveThread,
  verifyProjectAccess,
  type ProjectNeed,
} from "./lib/guards";
import { createPathResolver, fileIdAtPath, resolvePath } from "./lib/paths";
import {
  ALREADY_REVIEWED,
  capped,
  MAX_REVIEW_CHARS,
  MAX_STATS_CHARS,
} from "./lib/reviewLimits";
import {
  applyRevert,
  deleteRevert,
  fingerprint,
  saveRevert,
  type RevertStep,
} from "./lib/revertUndo";
import { recordVersion } from "./lib/versions";

/** Files listed for one run; runs rarely touch more. */
const MAX_FILES_PER_RUN = 500;

const getMessage = async (
  ctx: QueryCtx,
  messageId: Id<"messages">,
  need: ProjectNeed,
) => {
  const message = await ctx.db.get(messageId);
  if (!message) throw new ConvexError("Reply not found");
  await verifyProjectAccess(ctx, message.projectId, need);
  return message;
};

/** The reply a checkpoint belongs to; the checkpoint's access check already covered its project. */
const getCheckpointMessage = async (
  ctx: QueryCtx,
  checkpoint: Doc<"checkpoints">,
) => {
  const message = await ctx.db.get(checkpoint.messageId);
  if (!message) throw new ConvexError("Reply not found");
  return message;
};

const getCheckpoint = async (
  ctx: QueryCtx,
  checkpointId: Id<"checkpoints">,
  need: ProjectNeed,
) => {
  const checkpoint = await ctx.db.get(checkpointId);
  if (!checkpoint) throw new ConvexError("Change not found");
  await verifyProjectAccess(ctx, checkpoint.projectId, need);
  return checkpoint;
};

/** All of the run's changes still to review: undone or kept together, or not at all. */
const pendingOf = (ctx: QueryCtx, messageId: Id<"messages">) =>
  ctx.db
    .query("checkpoints")
    .withIndex("by_message_status", (q) =>
      q.eq("messageId", messageId).eq("status", "pending"),
    )
    .collect();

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
): "added" | "modified" | "deleted" => {
  if (!existedBefore) return "added";
  return existsNow ? "modified" : "deleted";
};

interface CurrentText {
  node: Doc<"files"> | null;
  text: string | undefined;
}

/** The text of a resolved path; undefined when it is gone, a folder or binary. */
const textOf = (node: Doc<"files"> | null): CurrentText =>
  node?.type === "file" && !node.storageId
    ? { node, text: node.content ?? "" }
    : { node: null, text: undefined };

/** The file's text now; undefined when it is gone (or binary). */
const currentText = async (
  ctx: QueryCtx,
  checkpoint: Doc<"checkpoints">,
): Promise<CurrentText> =>
  textOf(await resolvePath(ctx, checkpoint.projectId, checkpoint.path));

/**
 * The file as the run left it: recorded when the run stopped, or for runs
 * from before that was recorded, the file now. Null: the run deleted it.
 */
const finalOf = (checkpoint: Doc<"checkpoints">, now: string | undefined) =>
  checkpoint.finalContent === undefined
    ? (now ?? null)
    : checkpoint.finalContent;

interface Review {
  node: Doc<"files">;
  text: string;
  final: string;
  hunks: AgentHunk[];
}

/**
 * The run's hunks placed in the file now. Null when the file can't be
 * reviewed hunk by hunk: it is gone, binary, deleted by the run, or too big.
 */
const reviewFrom = (
  checkpoint: Doc<"checkpoints">,
  { node, text }: CurrentText,
): Review | null => {
  if (!node || text === undefined) return null;
  const final = finalOf(checkpoint, text);
  if (final === null) return null;
  const before = checkpoint.before ?? "";
  if (before.length + final.length + text.length > MAX_REVIEW_CHARS) {
    return null;
  }
  const hunks = locateHunks(
    runHunks(before, final),
    final,
    text,
    checkpoint.keptIds ?? [],
  );
  return { node, text, final, hunks };
};

const reviewOf = async (ctx: QueryCtx, checkpoint: Doc<"checkpoints">) =>
  reviewFrom(checkpoint, await currentText(ctx, checkpoint));

export type HunkCounts = {
  /** Null when the file is too large to split into hunks. */
  pending: number | null;
  kept: number;
  undone: number;
};

/** Live counts while the file is pending; the frozen ones once it closed. */
const hunkCounts = (
  checkpoint: Doc<"checkpoints">,
  current: CurrentText,
): HunkCounts => {
  if (checkpoint.status !== "pending") {
    return {
      pending: 0,
      kept: checkpoint.keptHunks ?? 0,
      undone: checkpoint.undoneHunks ?? 0,
    };
  }
  const review = reviewFrom(checkpoint, current);
  if (review) return countHunks(review.hunks);
  // A created or deleted file is one change; a huge one is not counted.
  return { pending: current.node ? null : 1, kept: 0, undone: 0 };
};

/**
 * The files a run touched as they were before it (null: they didn't exist),
 * so its changes can be checked against them.
 */
export const beforeRun = query({
  args: { messageId: v.id("messages") },
  handler: async (ctx, args) => {
    await getMessage(ctx, args.messageId, "view");
    const rows = await ctx.db
      .query("checkpoints")
      .withIndex("by_message", (q) => q.eq("messageId", args.messageId))
      .take(MAX_FILES_PER_RUN);
    return rows
      .filter((row) => !row.isFolder)
      .map(({ path, before, existedBefore }) => ({
        path,
        before: existedBefore ? (before ?? "") : null,
      }));
  },
});

/**
 * Files a run changed, without contents (diffs load per file with `getDiff`).
 * Sorted by path.
 */
export const listByMessage = query({
  args: { messageId: v.id("messages") },
  handler: async (ctx, args) => {
    const message = await getMessage(ctx, args.messageId, "view");
    const checkpoints = await fileCheckpoints(ctx, message._id);

    const files = await Promise.all(
      checkpoints.map(async (checkpoint) => {
        const current = await resolvePath(
          ctx,
          checkpoint.projectId,
          checkpoint.path,
        );
        const existsNow = current?.type === "file";
        const final = finalOf(
          checkpoint,
          existsNow ? (current.content ?? "") : undefined,
        );
        return {
          _id: checkpoint._id,
          path: checkpoint.path,
          status: checkpoint.status,
          kind: changeKind(checkpoint.existedBefore, final !== null),
          hunks: hunkCounts(checkpoint, textOf(current)),
          /** Changes whenever the file's diff does. */
          version: diffVersion(
            checkpoint.existedBefore ? checkpoint.before : undefined,
            final,
            // Until the run's result is recorded, an image is told by its blob.
            checkpoint.finalContent === undefined
              ? current?.storageId
              : undefined,
          ),
          // The run left the file as it found it.
          unchanged:
            checkpoint.existedBefore === (final !== null) &&
            (checkpoint.before ?? "") === (final ?? ""),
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
const MAX_STATS_BYTES = 5 * 1024 * 1024;
/** Runs only need counting, so more of their rows can be read. */
const MAX_RUN_BYTES = 10 * 1024 * 1024;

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
    await verifyProjectAccess(ctx, conversation.projectId, "view");

    const { batch: checkpoints } = await takeBatch(
      ctx.db
        .query("checkpoints")
        .withIndex("by_conversation", (q) =>
          q.eq("conversationId", args.conversationId),
        )
        .order("desc"),
      MAX_STATS_CHECKPOINTS,
      MAX_STATS_BYTES,
    );
    // Many replies change the same files: each is read once, and only as
    // many as fit in what one query may read.
    const nodes = new Map<string, Doc<"files"> | null>();
    let fileBytes = 0;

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
      let current = nodes.get(checkpoint.path);
      if (current === undefined) {
        if (fileBytes >= MAX_STATS_BYTES) break;
        current = await resolvePath(ctx, checkpoint.projectId, checkpoint.path);
        nodes.set(checkpoint.path, current);
        fileBytes += sizeOf(current);
      }
      const existsNow = current?.type === "file";
      const before = checkpoint.existedBefore
        ? (checkpoint.before ?? "")
        : undefined;
      // What the run itself changed, not edits made since.
      const after =
        finalOf(checkpoint, existsNow ? (current?.content ?? "") : undefined) ??
        undefined;
      // A reverted file is back to `before`; nothing left to count.
      const stats =
        checkpoint.status === "reverted" ? null : lineStats(before, after);
      if (
        checkpoint.status === "pending" &&
        checkpoint.existedBefore === (after !== undefined) &&
        before === after
      ) {
        continue;
      }
      (byMessage[checkpoint.messageId] ??= []).push({
        _id: checkpoint._id,
        path: checkpoint.path,
        status: checkpoint.status,
        kind: changeKind(checkpoint.existedBefore, after !== undefined),
        added: stats?.added ?? null,
        removed: stats?.removed ?? null,
        hunks: hunkCounts(checkpoint, textOf(current)),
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
    await verifyProjectAccess(ctx, conversation.projectId, "view");

    const { batch: checkpoints } = await takeBatch(
      ctx.db
        .query("checkpoints")
        .withIndex("by_conversation", (q) =>
          q.eq("conversationId", args.conversationId),
        )
        .order("desc"),
      1000,
      MAX_RUN_BYTES,
    );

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

/**
 * One changed file: before the run, as the run left it, and now (each
 * size-capped). The client places the run's hunks with `locateHunks`.
 */
export const getDiff = query({
  args: { checkpointId: v.id("checkpoints") },
  handler: async (ctx, args) => {
    const checkpoint = await getCheckpoint(ctx, args.checkpointId, "view");
    const node = await resolvePath(ctx, checkpoint.projectId, checkpoint.path);
    const { text } = textOf(node);
    const before = capped(
      checkpoint.existedBefore ? checkpoint.before : undefined,
    );
    const final = capped(finalOf(checkpoint, text) ?? undefined);
    const after = capped(text);
    return {
      path: checkpoint.path,
      status: checkpoint.status,
      /** An image or other file without text to compare. */
      binary: Boolean(node?.storageId),
      existedBefore: checkpoint.existedBefore,
      before: before.text,
      /** The file as the run left it (undefined: the run deleted it). */
      final: final.text,
      /** The file now (undefined: it is gone). */
      after: after.text,
      /** Null for reviews closed before kept hunks were recorded. */
      keptIds: checkpoint.keptIds ?? null,
      /** Frozen counts, once the file's review closed. */
      kept: checkpoint.keptHunks ?? 0,
      undone: checkpoint.undoneHunks ?? 0,
      running:
        (await ctx.db.get(checkpoint.messageId))?.status === "processing",
      truncated: before.truncated || final.truncated || after.truncated,
    };
  },
});

/** Resolves a project path to a file id, e.g. to open it in the editor. */
export const findFile = query({
  args: { projectId: v.id("projects"), path: v.string() },
  handler: async (ctx, args) => {
    await verifyProjectAccess(ctx, args.projectId, "view");
    return await fileIdAtPath(ctx, args.projectId, args.path);
  },
});

/**
 * Records the run's final content the first time a hunk of an older run
 * (from before final contents were recorded) is reviewed, so its hunk ids
 * stay put from here on.
 */
const sealed = async (ctx: MutationCtx, checkpoint: Doc<"checkpoints">) => {
  if (checkpoint.finalContent !== undefined) return checkpoint;
  const { text } = await currentText(ctx, checkpoint);
  const finalContent = text ?? null;
  // A file too large to keep twice is compared with the file now each time.
  if (fitsInRow(checkpoint.before, finalContent)) {
    await ctx.db.patch(checkpoint._id, { finalContent });
  }
  return { ...checkpoint, finalContent };
};

/**
 * Closes the file's review once no hunk is open: accepted if any change was
 * kept, else reverted. A created file whose every line was undone is removed,
 * as a file-level Undo would do. Returns whether it closed.
 */
const settle = async (
  ctx: MutationCtx,
  checkpoint: Doc<"checkpoints">,
  hunks: AgentHunk[],
  text: string | undefined,
  log?: RevertStep[],
) => {
  const counts = countHunks(hunks);
  if (counts.pending > 0) return false;
  if (!checkpoint.existedBefore && counts.kept === 0 && text === "") {
    await revertCheckpoints(ctx, [checkpoint], log);
    await touchProject(ctx, checkpoint.projectId);
  }
  await ctx.db.patch(checkpoint._id, {
    status: counts.kept > 0 ? "accepted" : "reverted",
    keptHunks: counts.kept,
    undoneHunks: counts.undone,
    updatedAt: Date.now(),
  });
  return true;
};

/** Saves `content` to the file the way an editor save would. */
const writeFile = async (
  ctx: MutationCtx,
  node: Doc<"files">,
  content: string,
  log: RevertStep[],
) => {
  await recordVersion(ctx, node, content, "user");
  const now = Date.now();
  await ctx.db.patch(node._id, { content, updatedAt: now });
  await touchProject(ctx, node.projectId, now);
  log.push({
    kind: "text",
    fileId: node._id,
    content: node.content ?? "",
    left: await fingerprint(content),
  });
};

/**
 * Past this much text, a revert keeps no undo log: writing the log in the same
 * transaction could pass what Convex lets one write.
 */
const MAX_UNDOABLE_BYTES = 4 * 1024 * 1024;

/** Whether reverting these files is small enough to be taken back. */
const fitsUndo = async (ctx: QueryCtx, checkpoints: Doc<"checkpoints">[]) => {
  let bytes = 0;
  for (const checkpoint of checkpoints) {
    if (checkpoint.isFolder) continue;
    const { text } = await currentText(ctx, checkpoint);
    bytes += sizeOf(checkpoint.before ?? "") + sizeOf(text ?? "");
    if (bytes > MAX_UNDOABLE_BYTES) return false;
  }
  return true;
};

/** Asked before "Revert all", to warn when it can't be taken back. */
export const canUndoRevertRun = query({
  args: { messageId: v.id("messages") },
  handler: async (ctx, args) => {
    const message = await getMessage(ctx, args.messageId, "view");
    return await fitsUndo(ctx, await pendingOf(ctx, message._id));
  },
});

/**
 * Runs a revert and keeps what an undo of it needs: the steps it logs, and how
 * each checkpoint was reviewed before. Resolves to the id that undoes it.
 */
const undoable = async <T>(
  ctx: MutationCtx,
  projectId: Id<"projects">,
  checkpoints: Doc<"checkpoints">[],
  revert: (log: RevertStep[]) => Promise<T>,
) => {
  const log: RevertStep[] = [];
  // Measured first: reverting changes what the files hold.
  const fits = await fitsUndo(ctx, checkpoints);
  const result = await revert(log);
  for (const before of checkpoints) {
    const after = await ctx.db.get(before._id);
    if (!after || after.status === before.status) continue;
    log.push({
      kind: "checkpoint",
      id: before._id,
      status: before.status,
      keptIds: before.keptIds,
      keptHunks: before.keptHunks,
      undoneHunks: before.undoneHunks,
      left: after.status,
    });
  }
  return {
    result,
    undoId: fits ? await saveRevert(ctx, projectId, log) : null,
    tooLarge: !fits && log.length > 0,
  };
};

/**
 * Whether undoing left nothing of a file the run created. It is then removed
 * as it is, so what can be restored is the file and not an empty one.
 */
const emptiedCreated = (
  checkpoint: Doc<"checkpoints">,
  hunks: AgentHunk[],
  text: string,
) => {
  const { pending, kept } = countHunks(hunks);
  return !checkpoint.existedBefore && !pending && !kept && text === "";
};

/**
 * Undoes every open hunk of each file. Hunks already kept, and lines the user
 * changed since the run, stay. Files that can't be reviewed hunk by hunk
 * (deleted by the run, gone, or huge) go back to how they were before it.
 * Returns how many files kept edited changes that could not be undone.
 */
const undoPending = async (
  ctx: MutationCtx,
  checkpoints: Doc<"checkpoints">[],
  log: RevertStep[],
) => {
  const whole: Doc<"checkpoints">[] = [];
  let edited = 0;
  for (const original of checkpoints) {
    const checkpoint = await sealed(ctx, original);
    const review = await reviewOf(ctx, checkpoint);
    if (!review) {
      whole.push(checkpoint);
      continue;
    }
    const { text, undone } = undoPendingInText(
      review.text,
      review.hunks,
      checkpoint.before,
    );
    const hunks = locateHunks(
      runHunks(checkpoint.before ?? "", review.final),
      review.final,
      text,
      checkpoint.keptIds ?? [],
    );
    if (undone > 0 && !emptiedCreated(checkpoint, hunks, text)) {
      await writeFile(ctx, review.node, text, log);
    }
    if (!(await settle(ctx, checkpoint, hunks, text, log))) edited += 1;
  }
  if (whole.length > 0) {
    await revertCheckpoints(ctx, whole, log);
    await Promise.all(
      whole.map((c) => ctx.db.patch(c._id, { undoneHunks: 1 })),
    );
  }
  return { edited };
};

/** Keeps every open hunk of each file and closes its review. */
const keepPending = async (
  ctx: MutationCtx,
  checkpoints: Doc<"checkpoints">[],
) => {
  const now = Date.now();
  for (const original of checkpoints) {
    const checkpoint = await sealed(ctx, original);
    const review = await reviewOf(ctx, checkpoint);
    const hunks = review?.hunks ?? [];
    const keptIds = [
      ...(checkpoint.keptIds ?? []),
      ...hunks.filter(isOpen).map((hunk) => hunk.id),
    ];
    const counts = review ? countHunks(hunks) : null;
    await ctx.db.patch(checkpoint._id, {
      keptIds,
      status: "accepted",
      keptHunks: counts ? counts.kept + counts.pending : 1,
      undoneHunks: counts?.undone ?? 0,
      updatedAt: now,
    });
  }
};

const EDITED_FILES = (count: number) =>
  count === 1
    ? "One file has changes you edited after the agent; those were left as they are."
    : `${count} files have changes you edited after the agent; those were left as they are.`;

export const revertFile = mutation({
  args: { checkpointId: v.id("checkpoints") },
  handler: async (ctx, args) => {
    const checkpoint = await getCheckpoint(ctx, args.checkpointId, "edit");
    const message = await getCheckpointMessage(ctx, checkpoint);
    assertNotRunning(message);
    if (checkpoint.status !== "pending") {
      return { message: null, undoId: null };
    }

    const { result, undoId } = await undoable(
      ctx,
      checkpoint.projectId,
      [checkpoint],
      (log) => undoPending(ctx, [checkpoint], log),
    );
    await touchProject(ctx, checkpoint.projectId);
    return { message: result.edited > 0 ? EDITED_MESSAGE : null, undoId };
  },
});

/** Reverts every file the run changed that is still pending review. */
export const revertRun = mutation({
  args: { messageId: v.id("messages") },
  handler: async (ctx, args) => {
    const message = await getMessage(ctx, args.messageId, "edit");
    assertNotRunning(message);

    const pending = await pendingOf(ctx, message._id);
    if (pending.length === 0) return { message: null, undoId: null };

    // Folder entries are restored or removed with the files, as before.
    const folders = pending.filter((c) => c.isFolder);
    const { result, undoId, tooLarge } = await undoable(
      ctx,
      message.projectId,
      pending,
      async (log) => {
        const undone = await undoPending(
          ctx,
          pending.filter((c) => !c.isFolder),
          log,
        );
        if (folders.length > 0) await revertCheckpoints(ctx, folders, log);
        return undone;
      },
    );
    await touchProject(ctx, message.projectId);
    const { edited } = result;
    return {
      message: edited > 0 ? EDITED_FILES(edited) : null,
      undoId,
      tooLarge,
    };
  },
});

export const acceptFile = mutation({
  args: { checkpointId: v.id("checkpoints") },
  handler: async (ctx, args) => {
    const checkpoint = await getCheckpoint(ctx, args.checkpointId, "edit");
    if (checkpoint.status !== "pending") return;
    await keepPending(ctx, [checkpoint]);
  },
});

export const acceptRun = mutation({
  args: { messageId: v.id("messages") },
  handler: async (ctx, args) => {
    const message = await getMessage(ctx, args.messageId, "edit");
    const checkpoints = await pendingOf(ctx, message._id);
    await keepPending(
      ctx,
      checkpoints.filter((c) => !c.isFolder),
    );
    // Folder entries have nothing to review; close them with the run.
    const now = Date.now();
    await Promise.all(
      checkpoints
        .filter((c) => c.isFolder)
        .map((c) =>
          ctx.db.patch(c._id, { status: "accepted", updatedAt: now }),
        ),
    );
  },
});

/* ───────────────────────────── per-hunk review ───────────────────────────── */

/** One of the run's hunks, by its id (see `runHunks`). */
const hunkArgs = {
  checkpointId: v.id("checkpoints"),
  hunkId: v.number(),
};

/** The checkpoint and its review, for a hunk action. */
const getReviewable = async (
  ctx: MutationCtx,
  checkpointId: Id<"checkpoints">,
) => {
  const original = await getCheckpoint(ctx, checkpointId, "edit");
  if (original.isFolder) throw new ConvexError("Folders have no hunks");
  if (original.status !== "pending") throw new ConvexError(ALREADY_REVIEWED);
  assertNotRunning(await getCheckpointMessage(ctx, original));
  const checkpoint = await sealed(ctx, original);
  const review = await reviewOf(ctx, checkpoint);
  if (!review) {
    throw new ConvexError(
      "This file can't be reviewed change by change. Use Keep all or Undo all.",
    );
  }
  return { checkpoint, review };
};

/**
 * Keeps one hunk. The file is not touched; the hunk stops showing as a
 * change to review.
 */
export const keepHunk = mutation({
  args: hunkArgs,
  handler: async (ctx, args) => {
    const { checkpoint, review } = await getReviewable(ctx, args.checkpointId);
    const hunk = review.hunks.find((h) => h.id === args.hunkId);
    if (!hunk || !isOpen(hunk)) throw new ConvexError(ALREADY_REVIEWED);
    const keptIds = [...(checkpoint.keptIds ?? []), hunk.id];
    await ctx.db.patch(checkpoint._id, { keptIds, updatedAt: Date.now() });
    const hunks = review.hunks.map((h) =>
      h.id === hunk.id ? { ...h, state: "kept" as const } : h,
    );
    await settle(ctx, { ...checkpoint, keptIds }, hunks, review.text);
  },
});

/**
 * Undoes one hunk in the file: only its lines go back to how they were
 * before the run, so other edits stay. Refused when the user changed those
 * lines since. Saved like an editor save.
 */
export const undoHunk = mutation({
  args: hunkArgs,
  handler: async (ctx, args) => {
    const { checkpoint, review } = await getReviewable(ctx, args.checkpointId);
    const hunk = review.hunks.find((h) => h.id === args.hunkId);
    if (!hunk || !isOpen(hunk)) throw new ConvexError(ALREADY_REVIEWED);
    if (hunk.state === "edited") throw new ConvexError(EDITED_MESSAGE);
    const content = undoInText(review.text, hunk, checkpoint.before);
    if (content === null) throw new ConvexError(EDITED_MESSAGE);

    const { undoId } = await undoable(
      ctx,
      checkpoint.projectId,
      [checkpoint],
      async (log) => {
        const hunks = locateHunks(
          runHunks(checkpoint.before ?? "", review.final),
          review.final,
          content,
          checkpoint.keptIds ?? [],
        );
        if (!emptiedCreated(checkpoint, hunks, content)) {
          await writeFile(ctx, review.node, content, log);
        }
        await settle(ctx, checkpoint, hunks, content, log);
      },
    );
    return { message: null, undoId };
  },
});

/** Takes a revert back: the files and their review state as they were. */
export const undoRevert = mutation({
  args: { revertId: v.id("reverts") },
  handler: async (ctx, args) => {
    const revert = await ctx.db.get(args.revertId);
    if (!revert) throw new ConvexError("It's too late to undo this.");
    const { userId } = await verifyProjectAccess(ctx, revert.projectId, "edit");
    if (revert.userId !== userId) throw new ConvexError("Change not found");
    await applyRevert(ctx, revert);
    await touchProject(ctx, revert.projectId);
  },
});

export const forgetRevert = internalMutation({
  args: { revertId: v.id("reverts") },
  handler: (ctx, { revertId }) => deleteRevert(ctx, revertId),
});

/**
 * The editor undoes hunks itself (an undoable edit, saved by autosave), then
 * calls this once the save has landed: undone hunks are read from the file,
 * so this only closes the review when nothing is left open. A file the run
 * created goes away with its last change; `undoId` brings it back.
 */
export const syncReview = mutation({
  args: { checkpointId: v.id("checkpoints") },
  handler: async (ctx, args) => {
    const original = await getCheckpoint(ctx, args.checkpointId, "edit");
    if (original.status !== "pending" || original.isFolder) return;
    const message = await getCheckpointMessage(ctx, original);
    if (message.status === "processing") return;
    const checkpoint = await sealed(ctx, original);
    const review = await reviewOf(ctx, checkpoint);
    if (!review) return;
    if (!emptiedCreated(checkpoint, review.hunks, review.text)) {
      await settle(ctx, checkpoint, review.hunks, review.text);
      return;
    }
    // Removed as the agent left it, so that is what an undo brings back.
    await ctx.db.patch(review.node._id, { content: review.final });
    const { undoId } = await undoable(
      ctx,
      checkpoint.projectId,
      [checkpoint],
      (log) => undoPending(ctx, [checkpoint], log),
    );
    return { removed: true, undoId };
  },
});

/** Later runs of one file looked at when its review opens again. */
const MAX_LATER_RUNS = 50;

/** Whether a closed review has a change that is back in the file. */
const canReopen = async (ctx: QueryCtx, checkpoint: Doc<"checkpoints">) => {
  if (checkpoint.isFolder) return false;
  // Reviews closed before kept hunks were recorded can't tell kept from open.
  if (checkpoint.keptIds === undefined && checkpoint.status !== "reverted") {
    return false;
  }
  // Without the run's text there is nothing to compare with.
  if (typeof checkpoint.finalContent !== "string") return false;
  const message = await getCheckpointMessage(ctx, checkpoint);
  if (message.status === "processing") return false;
  const review = await reviewOf(ctx, checkpoint);
  return review?.hunks.some((hunk) => hunk.state === "pending") ?? false;
};

/**
 * Opens a closed review again when one of its changes is back in the file
 * word for word, e.g. after ⌘Z brought back the last hunk the user undid.
 * The reviews of later runs on the file open too when their changes are back,
 * also while this one is open. A later one that was kept is the one that
 * counts, so nothing before it opens; one that is still undone changed
 * nothing. Returns whether any reopened.
 */
export const reopenReview = mutation({
  args: { checkpointId: v.id("checkpoints") },
  handler: async (ctx, args) => {
    const original = await getCheckpoint(ctx, args.checkpointId, "edit");
    const later = await ctx.db
      .query("checkpoints")
      .withIndex("by_project_path", (q) =>
        q
          .eq("projectId", original.projectId)
          .eq("path", original.path)
          .gt("_creationTime", original._creationTime),
      )
      .order("desc")
      .take(MAX_LATER_RUNS);
    let reopened = false;
    for (const checkpoint of [...later, original]) {
      if (checkpoint.status === "pending") continue;
      if (!(await canReopen(ctx, checkpoint))) {
        if (checkpoint.status === "reverted") continue;
        break;
      }
      await ctx.db.patch(checkpoint._id, {
        status: "pending",
        keptHunks: undefined,
        undoneHunks: undefined,
        updatedAt: Date.now(),
      });
      reopened = true;
    }
    return reopened;
  },
});

const filePath = (ctx: QueryCtx, file: Doc<"files">) =>
  createPathResolver(ctx)(file);

/** Changes waiting for review, but not those of threads that were deleted. */
const pendingInProject = async (ctx: QueryCtx, projectId: Id<"projects">) => {
  const pending = await ctx.db
    .query("checkpoints")
    .withIndex("by_project_status", (q) =>
      q.eq("projectId", projectId).eq("status", "pending"),
    )
    .order("desc")
    .take(MAX_FILES_PER_RUN);
  const threads = new Map<Id<"conversations">, boolean>();
  for (const { conversationId } of pending) {
    if (threads.has(conversationId)) continue;
    const live = (await getLiveThread(ctx, conversationId)) !== null;
    threads.set(conversationId, live);
  }
  return pending.filter((c) => !c.isFolder && threads.get(c.conversationId));
};

/**
 * The newest agent run with changes still to review in a file, for the
 * editor's inline review. The editor places the hunks in its own text.
 */
export const reviewForFile = query({
  args: { fileId: v.id("files") },
  handler: async (ctx, args) => {
    const file = await ctx.db.get(args.fileId);
    if (!file || file.type !== "file" || file.storageId) return null;
    await verifyProjectAccess(ctx, file.projectId, "view");
    const path = await filePath(ctx, file);
    for (const checkpoint of await pendingInProject(ctx, file.projectId)) {
      if (checkpoint.path !== path) continue;
      const message = await ctx.db.get(checkpoint.messageId);
      const running = message?.status === "processing";
      const review = running ? null : await reviewOf(ctx, checkpoint);
      if (!running && !review?.hunks.some(isOpen)) continue;
      return {
        checkpointId: checkpoint._id,
        messageId: checkpoint.messageId,
        conversationId: checkpoint.conversationId,
        path,
        before: checkpoint.before ?? "",
        final: review?.final ?? "",
        keptIds: checkpoint.keptIds ?? [],
        createdFile: !checkpoint.existedBefore,
        running,
      };
    }
    return null;
  },
});

/** Files in a project with agent changes still to review, by path. */
export const pendingFiles = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    await verifyProjectAccess(ctx, args.projectId, "view");
    const seen = new Set<string>();
    const files: { path: string; fileId: Id<"files"> }[] = [];
    for (const checkpoint of await pendingInProject(ctx, args.projectId)) {
      if (seen.has(checkpoint.path)) continue;
      const review = await reviewOf(ctx, checkpoint);
      if (!review?.hunks.some(isOpen)) continue;
      seen.add(checkpoint.path);
      files.push({ path: checkpoint.path, fileId: review.node._id });
    }
    return files.sort((a, b) => a.path.localeCompare(b.path));
  },
});
