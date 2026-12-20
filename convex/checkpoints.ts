/**
 * Review and undo for agent runs. Each run's checkpoints hold every path it
 * touched as it was before the run; the current file is the "after" side.
 */
import { ConvexError, v } from "convex/values";

import { diffLines, diffStats, splitLines } from "../src/lib/diff";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { revertCheckpoints } from "./lib/checkpoints";
import { touchProject } from "./lib/files";
import { verifyProjectAccess } from "./lib/guards";
import { normalizePath, resolvePath } from "./lib/paths";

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

/** Line counts are only computed for files small enough to diff cheaply. */
const MAX_STATS_CHARS = 60_000;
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
    return {
      path: checkpoint.path,
      status: checkpoint.status,
      before: before.text,
      after: after.text,
      truncated: before.truncated || after.truncated,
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

export const revertFile = mutation({
  args: { checkpointId: v.id("checkpoints") },
  handler: async (ctx, args) => {
    const checkpoint = await getOwnedCheckpoint(ctx, args.checkpointId);
    const message = await getOwnedMessage(ctx, checkpoint.messageId);
    assertNotRunning(message);
    if (checkpoint.status === "reverted") return;

    await revertCheckpoints(ctx, [checkpoint]);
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

    await revertCheckpoints(ctx, pending);
    await touchProject(ctx, message.projectId);
  },
});

export const acceptFile = mutation({
  args: { checkpointId: v.id("checkpoints") },
  handler: async (ctx, args) => {
    const checkpoint = await getOwnedCheckpoint(ctx, args.checkpointId);
    if (checkpoint.status !== "pending") return;
    await ctx.db.patch(checkpoint._id, {
      status: "accepted",
      updatedAt: Date.now(),
    });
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

    const now = Date.now();
    await Promise.all(
      checkpoints
        .filter((c) => c.status === "pending")
        .map((c) =>
          ctx.db.patch(c._id, { status: "accepted", updatedAt: now }),
        ),
    );
  },
});
