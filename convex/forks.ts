/**
 * "Fork from here": a new thread that starts with a copy of another one up to
 * a message, so a second idea can be tried while the first stays as it is.
 *
 * A thread on main keeps working on the project's files as they are now. A
 * branch thread's fork gets a branch of its own, with the files as they were
 * at that message.
 */
import { ConvexError, v } from "convex/values";

import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  action,
  internalMutation,
  mutation,
  type MutationCtx,
} from "./_generated/server";
import { takeBatch } from "./lib/batches";
import { copyBranchUndo, forkBranch } from "./lib/branches";
import { getLiveThread, verifyAuth, verifyProjectAccess } from "./lib/guards";
import { cutText } from "./lib/text";
import { promptStart } from "./lib/threads";
import { getUpload } from "./lib/uploads";

const COPY_BATCH = 50;
const COPY_BYTES = 2 * 1024 * 1024;
const MAX_TITLE = 80;
const SUFFIX = " (fork)";

const forkTitle = (title: string) => {
  const base = title.endsWith(SUFFIX) ? title.slice(0, -SUFFIX.length) : title;
  return cutText(base, 0, MAX_TITLE - SUFFIX.length).trimEnd() + SUFFIX;
};

/** Which messages the fork gets: those before `before`. */
interface ForkStart {
  threadId: Id<"conversations">;
  before: number;
  /** A message of the user's to write again, for the composer. */
  draft: { text: string; mode: Doc<"messages">["mode"] } | null;
}

/**
 * Makes the fork, with its branch. It counts as deleted until `finish`, so
 * nobody sees half a thread, and the trash removes one that never got there.
 */
export const begin = internalMutation({
  args: { messageId: v.id("messages") },
  handler: async (ctx, { messageId }): Promise<ForkStart> => {
    await verifyAuth(ctx);
    const message = await ctx.db.get(messageId);
    const source =
      message && (await getLiveThread(ctx, message.conversationId));
    if (!message || !source) throw new ConvexError("Message not found");
    const { userId } = await verifyProjectAccess(ctx, source.projectId, "edit");
    if (message.status === "processing") {
      throw new ConvexError("Wait until the agent is done with this reply.");
    }

    // A reply is part of the fork; a message of the user's is written again.
    const fromUser = message.role === "user";
    const next = fromUser
      ? message
      : await ctx.db
          .query("messages")
          .withIndex("by_conversation", (q) =>
            q
              .eq("conversationId", source._id)
              .gt("_creationTime", message._creationTime),
          )
          .first();
    const before = next?._creationTime ?? Number.MAX_SAFE_INTEGER;

    const mcpOff: Id<"mcpServers">[] = [];
    for (const serverId of source.mcpOff ?? []) {
      const server = await ctx.db.get(serverId);
      if (server?.ownerId === userId) mcpOff.push(serverId);
    }

    const now = Date.now();
    const threadId = await ctx.db.insert("conversations", {
      projectId: source.projectId,
      startedBy: userId,
      deletedAt: now,
      title: forkTitle(source.title),
      updatedAt: now,
      ...(source.onBranch && { onBranch: true }),
      ...(source.issue && { issue: source.issue }),
      ...(source.review && { review: source.review }),
      ...(mcpOff.length > 0 && { mcpOff }),
    });

    const branch = source.branchId ? await ctx.db.get(source.branchId) : null;
    // A merged or discarded branch starts again from main at the next message.
    if (source.onBranch && branch?.status === "open") {
      const branchId = await forkBranch(ctx, branch, {
        conversationId: threadId,
        ownerId: userId,
        before,
      });
      await ctx.db.patch(threadId, { branchId });
    }

    return {
      threadId,
      before,
      draft: fromUser ? { text: message.content, mode: message.mode } : null,
    };
  },
});

/** Images are kept once, however many copies of their message there are. */
const shareAttachments = async (ctx: MutationCtx, message: Doc<"messages">) => {
  for (const { storageId } of message.attachments ?? []) {
    const upload = await getUpload(ctx, storageId);
    if (upload) {
      await ctx.db.patch(upload._id, { copies: (upload.copies ?? 0) + 1 });
    }
  }
};

/** Copies the next messages, oldest first; returns where to go on, or null. */
export const copyMessages = internalMutation({
  args: {
    messageId: v.id("messages"),
    threadId: v.id("conversations"),
    /** `_creationTime` of the last message copied so far. */
    after: v.number(),
    before: v.number(),
  },
  handler: async (ctx, args): Promise<number | null> => {
    const from = await ctx.db.get(args.messageId);
    const source = from && (await getLiveThread(ctx, from.conversationId));
    const fork = await ctx.db.get(args.threadId);
    if (!source || !fork) throw new ConvexError("This thread was deleted");
    await verifyProjectAccess(ctx, source.projectId, "edit");

    const { batch, done } = await takeBatch(
      ctx.db
        .query("messages")
        .withIndex("by_conversation", (q) =>
          q
            .eq("conversationId", source._id)
            .gt("_creationTime", args.after)
            .lt("_creationTime", args.before),
        ),
      COPY_BATCH,
      COPY_BYTES,
    );

    const branch = source.branchId ? await ctx.db.get(source.branchId) : null;
    const branches =
      branch && fork.branchId ? { from: branch, to: fork.branchId } : null;
    let undoBytes = 0;

    for (const message of batch) {
      const { _id, _creationTime, ...fields } = message;
      const copyId = await ctx.db.insert("messages", {
        ...fields,
        conversationId: fork._id,
        sentAt: message.sentAt ?? _creationTime,
        // Only a running reply has a use for these.
        runId: undefined,
        lastActivityAt: undefined,
        // The run is paid for once, in the thread it ran in.
        usage: undefined,
        modelSwitch: message.modelSwitch && {
          ...message.modelSwitch,
          usage: undefined,
        },
        helpers: message.helpers?.map((helper) => ({ ...helper, usage: [] })),
        // Points at a message of the original.
        buildsPlan: undefined,
        // Commands go with the run that started them; their summary stays.
        toolActivity: message.toolActivity?.map((item) => ({
          ...item,
          commandId: undefined,
        })),
      });
      await shareAttachments(ctx, message);
      if (source.memory?.throughMessageId === _id) {
        const copy = await ctx.db.get(copyId);
        await ctx.db.patch(fork._id, {
          memory: {
            summary: source.memory.summary,
            throughMessageId: copyId,
            throughTime: copy!._creationTime,
          },
        });
      }
      if (message.role === "user") {
        await ctx.db.patch(fork._id, {
          latestPrompt: promptStart(message.content),
        });
      }
      if (message.role === "assistant") {
        await ctx.db.patch(fork._id, { status: message.status });
        if (branches) {
          undoBytes += await copyBranchUndo(ctx, branches, _id, copyId);
          if (undoBytes >= COPY_BYTES) return _creationTime;
        }
      }
    }
    return done ? null : batch[batch.length - 1]._creationTime;
  },
});

/** Puts the finished fork in its owner's lists. */
export const finish = internalMutation({
  args: { threadId: v.id("conversations") },
  handler: async (ctx, { threadId }) => {
    const fork = await ctx.db.get(threadId);
    if (!fork) throw new ConvexError("This thread was deleted");
    const { userId } = await verifyProjectAccess(ctx, fork.projectId, "edit");
    const now = Date.now();
    await ctx.db.patch(threadId, {
      ownerId: userId,
      deletedAt: undefined,
      updatedAt: now,
      // Nothing new to review until its first run.
      settledAt: now,
    });
    return { _id: threadId, projectId: fork.projectId };
  },
});

export const fork = action({
  args: { messageId: v.id("messages") },
  handler: async (
    ctx,
    { messageId },
  ): Promise<{
    thread: { _id: Id<"conversations">; projectId: Id<"projects"> };
    draft: ForkStart["draft"];
  }> => {
    const { threadId, before, draft } = await ctx.runMutation(
      internal.forks.begin,
      { messageId },
    );
    let after: number | null = 0;
    while (after !== null) {
      after = await ctx.runMutation(internal.forks.copyMessages, {
        messageId,
        threadId,
        after,
        before,
      });
    }
    const thread = await ctx.runMutation(internal.forks.finish, { threadId });
    return { thread, draft };
  },
});

/**
 * Hides a fork, or a thread made for a message, when its first message couldn't
 * be sent, so nothing is left behind. False when something did run in it: that
 * stays.
 */
export const discard = mutation({
  args: { threadId: v.id("conversations") },
  handler: async (ctx, { threadId }) => {
    const { subject: userId } = await verifyAuth(ctx);
    const thread = await getLiveThread(ctx, threadId);
    if (!thread || thread.ownerId !== userId) return false;
    await verifyProjectAccess(ctx, thread.projectId, "edit");
    const latest = await ctx.db
      .query("messages")
      .withIndex("by_conversation", (q) => q.eq("conversationId", threadId))
      .order("desc")
      .first();
    if (latest && thread.startedBy !== userId) return false;
    // For a fork: `finish` sets both at once, and a copied message knows when
    // it was sent.
    const untouched =
      !latest ||
      (thread.settledAt === thread.updatedAt && latest.sentAt !== undefined);
    if (!untouched) return false;
    // As `begin` left it: in nobody's lists, removed with the old trash.
    await ctx.db.patch(threadId, {
      ownerId: undefined,
      deletedAt: Date.now(),
    });
    return true;
  },
});
