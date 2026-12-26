/**
 * The message queue: follow-ups typed while a reply runs, sent one at a time
 * once it ends, also with every tab closed. The queuer reads it here; writes
 * come from the server, which checks budget, keys and access before sending
 * exactly as it does for a normal message (see `server/drain-queue.ts`).
 */
import { ConvexError, v } from "convex/values";

import type { Doc, Id } from "./_generated/dataModel";
import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { shownAttachments } from "./lib/attachments";
import {
  getLiveProject,
  getLiveThread,
  getProjectRole,
  roleAllows,
  validateInternalKey,
  verifyProjectAccess,
} from "./lib/guards";
import { MAX_QUEUED_MESSAGES, QUEUE_HOLD_MS, nextInQueue } from "./lib/queue";
import { cutText } from "./lib/text";
import { deleteAttachments } from "./lib/uploads";
import { agentMode, messageAttachment, messageContext } from "./schema";
import { beginExchange, verifyAttachments } from "./system";

const internalKey = v.string();
const MAX_CONTENT = 20_000;
/** Waiting messages looked at per step of the periodic check. */
const SWEEP_PAGE = 200;

const inThread = (
  ctx: QueryCtx | MutationCtx,
  conversationId: Id<"conversations">,
) =>
  ctx.db
    .query("queuedMessages")
    .withIndex("by_conversation", (q) => q.eq("conversationId", conversationId))
    .collect();

/** The caller's own queued messages in a thread, oldest first. */
export const list = query({
  args: { conversationId: v.id("conversations") },
  handler: async (ctx, { conversationId }) => {
    const thread = await getLiveThread(ctx, conversationId);
    if (!thread) return [];
    const { userId } = await verifyProjectAccess(ctx, thread.projectId, "view");
    return (await inThread(ctx, conversationId))
      .filter((item) => item.userId === userId)
      .map((item) => ({
        _id: item._id,
        content: item.content,
        attachments: shownAttachments(item.attachments ?? []).length,
        failed: item.failed,
        error: item.error ?? null,
      }));
  },
});

export const enqueue = mutation({
  args: {
    internalKey,
    conversationId: v.id("conversations"),
    userId: v.string(),
    content: v.string(),
    mode: agentMode,
    modelRef: v.optional(v.string()),
    context: v.optional(messageContext),
    attachments: v.optional(v.array(messageAttachment)),
  },
  handler: async (ctx, { internalKey, ...args }) => {
    validateInternalKey(internalKey);
    const thread = await getLiveThread(ctx, args.conversationId);
    const project = thread && (await getLiveProject(ctx, thread.projectId));
    if (!project) throw new ConvexError("Thread not found");
    const role = await getProjectRole(ctx, project, args.userId);
    if (!roleAllows(role, "edit")) {
      throw new ConvexError("You can view this project but not change it");
    }
    if (args.content.length > MAX_CONTENT) {
      throw new ConvexError("That message is too long");
    }
    const mine = (await inThread(ctx, args.conversationId)).filter(
      (item) => item.userId === args.userId,
    );
    if (mine.length >= MAX_QUEUED_MESSAGES) {
      throw new ConvexError(
        `Up to ${MAX_QUEUED_MESSAGES} messages can wait in a thread`,
      );
    }
    // Claimed now, so the files outlive the cleanup of unused uploads.
    const attachments = await verifyAttachments(
      ctx,
      project,
      args.userId,
      args.attachments ?? [],
    );
    return await ctx.db.insert("queuedMessages", {
      ...args,
      projectId: project._id,
      attachments: attachments.length > 0 ? attachments : undefined,
      failed: false,
    });
  },
});

/** The caller's own queued message, or null when it was sent or removed. */
const ownItem = async (
  ctx: MutationCtx,
  id: Id<"queuedMessages">,
  userId: string,
) => {
  const item = await ctx.db.get(id);
  if (!item || item.userId !== userId) return null;
  const project = await getLiveProject(ctx, item.projectId);
  const role = project && (await getProjectRole(ctx, project, userId));
  return roleAllows(role, "edit") ? item : null;
};

/**
 * Edits, retries, holds (while it is being edited) or releases a queued
 * message. Null when it is no longer there.
 */
export const update = mutation({
  args: {
    internalKey,
    id: v.id("queuedMessages"),
    userId: v.string(),
    action: v.union(
      v.literal("edit"),
      v.literal("retry"),
      v.literal("hold"),
      v.literal("release"),
    ),
    content: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const item = await ownItem(ctx, args.id, args.userId);
    if (!item) return null;
    if (args.action === "edit") {
      const content = args.content?.trim() ?? "";
      if (!content && !item.attachments) {
        throw new ConvexError("Message can't be empty");
      }
      if (content.length > MAX_CONTENT) {
        throw new ConvexError("That message is too long");
      }
      await ctx.db.patch(item._id, {
        content,
        heldUntil: undefined,
        failed: false,
        error: undefined,
      });
    } else if (args.action === "retry") {
      await ctx.db.patch(item._id, { failed: false, error: undefined });
    } else {
      await ctx.db.patch(item._id, {
        heldUntil:
          args.action === "hold" ? Date.now() + QUEUE_HOLD_MS : undefined,
      });
    }
    return item.conversationId;
  },
});

const discard = async (ctx: MutationCtx, item: Doc<"queuedMessages">) => {
  await ctx.db.delete(item._id);
  await deleteAttachments(ctx, item.projectId, item.attachments ?? []);
};

export const remove = mutation({
  args: { internalKey, id: v.id("queuedMessages"), userId: v.string() },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const item = await ownItem(ctx, args.id, args.userId);
    if (!item) return null;
    await discard(ctx, item);
    return item.conversationId;
  },
});

/** The message to send now, or null while a reply runs or none can go. */
const due = async (
  ctx: QueryCtx | MutationCtx,
  conversationId: Id<"conversations">,
) => {
  const thread = await getLiveThread(ctx, conversationId);
  if (!thread || !(await getLiveProject(ctx, thread.projectId))) return null;
  const running = await ctx.db
    .query("messages")
    .withIndex("by_conversation_status", (q) =>
      q.eq("conversationId", conversationId).eq("status", "processing"),
    )
    .first();
  if (running) return null;
  return nextInQueue(await inThread(ctx, conversationId), Date.now());
};

export const next = query({
  args: { internalKey, conversationId: v.id("conversations") },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    return await due(ctx, args.conversationId);
  },
});

/**
 * Sends a queued message, after the server's checks passed. In one step, so
 * it goes out once; null when it was edited, removed or overtaken meanwhile.
 */
export const send = mutation({
  args: { internalKey, id: v.id("queuedMessages"), content: v.string() },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const item = await ctx.db.get(args.id);
    if (!item || item.content !== args.content) return null;
    if ((await due(ctx, item.conversationId))?._id !== item._id) return null;
    const started = await beginExchange(ctx, {
      conversationId: item.conversationId,
      userId: item.userId,
      content: item.content,
      mode: item.mode,
      context: item.context,
      verified: item.attachments ?? [],
    });
    await ctx.db.delete(item._id);
    return started;
  },
});

/** Keeps why a queued message couldn't be sent. */
export const fail = mutation({
  args: { internalKey, id: v.id("queuedMessages"), error: v.string() },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    if (await ctx.db.get(args.id)) {
      await ctx.db.patch(args.id, {
        failed: true,
        error: cutText(args.error, 0, 500),
      });
    }
  },
});

/**
 * Drops a message whose sender can no longer change the project. One in a
 * thread or project that was just deleted stays, to come back with it.
 */
export const drop = mutation({
  args: { internalKey, id: v.id("queuedMessages") },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const item = await ctx.db.get(args.id);
    if (!item || !(await getLiveThread(ctx, item.conversationId))) return;
    const project = await getLiveProject(ctx, item.projectId);
    if (!project) return;
    const role = await getProjectRole(ctx, project, item.userId);
    if (!roleAllows(role, "edit")) await discard(ctx, item);
  },
});

/**
 * Threads with a message still to send, for the periodic check, a page at a
 * time: messages that can't go yet must not hide the ones after them.
 */
export const waiting = query({
  args: { internalKey, cursor: v.union(v.string(), v.null()) },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const { page, isDone, continueCursor } = await ctx.db
      .query("queuedMessages")
      .withIndex("by_failed", (q) => q.eq("failed", false))
      .paginate({
        cursor: args.cursor,
        numItems: SWEEP_PAGE,
        maximumBytesRead: 4 * 1024 * 1024,
      });
    return {
      threads: [...new Set(page.map((item) => item.conversationId))],
      cursor: isDone ? null : continueCursor,
    };
  },
});
