import { paginationOptsValidator } from "convex/server";
import { ConvexError, v } from "convex/values";

import { parseModelRef } from "../src/lib/ai/model-ref";
import { api, internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  action,
  internalQuery,
  mutation,
  query,
  type QueryCtx,
} from "./_generated/server";
import { ATTACHMENT_UPLOAD_TTL_MS } from "./lib/attachments";
import { undoBranchRuns } from "./lib/branches";
import { revertCheckpoints } from "./lib/checkpoints";
import { touchProject } from "./lib/files";
import { getLiveThread, verifyProjectAccess } from "./lib/guards";
import { ensureFolder, resolvePath, splitPath } from "./lib/paths";
import {
  FLINT_RULES_PATH,
  RULES_PATHS,
  RULES_TEMPLATE,
  capRules,
  pickActiveRules,
} from "./lib/rules";
import { cancelProcessing, getProcessingInConversation } from "./lib/stopRuns";
import {
  deleteCommands,
  deleteOwnedAttachments,
  getUpload,
} from "./lib/uploads";

const MAX_TITLE_LENGTH = 80;
const MAX_PINNED = 20;

const normalizeTitle = (title: string) => {
  const trimmed = title.trim().slice(0, MAX_TITLE_LENGTH);
  if (!trimmed) {
    throw new ConvexError("Title cannot be empty");
  }
  return trimmed;
};

/**
 * Loads a conversation the signed-in user owns. Returns null when it no longer
 * exists (e.g. just deleted) so subscribed queries settle instead of throwing.
 */
const findOwnedConversation = async (
  ctx: QueryCtx,
  conversationId: Id<"conversations">,
) => {
  const conversation = await getLiveThread(ctx, conversationId);
  if (!conversation) return null;
  await verifyProjectAccess(ctx, conversation.projectId);
  return conversation;
};

const getOwnedConversation = async (
  ctx: QueryCtx,
  conversationId: Id<"conversations">,
) => {
  const conversation = await findOwnedConversation(ctx, conversationId);
  if (!conversation) {
    throw new ConvexError("Conversation not found");
  }
  return conversation;
};

/** The conversation with the owner of its project, for mutations that need both. */
const getOwnedConversationWithOwner = async (
  ctx: QueryCtx,
  conversationId: Id<"conversations">,
) => {
  const conversation = await getLiveThread(ctx, conversationId);
  if (!conversation) throw new ConvexError("Conversation not found");
  const { ownerId } = await verifyProjectAccess(ctx, conversation.projectId);
  return { conversation, ownerId };
};

/** Thread list row: the conversation without anything heavy. */
const toThread = (conversation: Doc<"conversations">) => ({
  _id: conversation._id,
  projectId: conversation.projectId,
  title: conversation.title,
  updatedAt: conversation.updatedAt,
  status: conversation.status ?? null,
  pinnedAt: conversation.pinnedAt ?? null,
  archivedAt: conversation.archivedAt ?? null,
  modelRef: conversation.modelRef ?? null,
});

const emptyPage = { page: [], isDone: true, continueCursor: "" };

export const create = mutation({
  args: {
    projectId: v.id("projects"),
    title: v.string(),
    /** Run the thread on its own branch instead of the project's main files. */
    onBranch: v.optional(v.boolean()),
    /** MCP servers switched off in the composer before the thread existed. */
    mcpOff: v.optional(v.array(v.id("mcpServers"))),
    /** An issue of the project's GitHub repository to work on. */
    issueNumber: v.optional(v.number()),
    /** One of two threads that try the same task with different models. */
    comparison: v.optional(v.object({ id: v.string(), modelRef: v.string() })),
  },
  handler: async (ctx, args) => {
    const { ownerId, project } = await verifyProjectAccess(ctx, args.projectId);
    const { git } = project;

    const { issueNumber } = args;
    if (issueNumber !== undefined) {
      if (!git) throw new ConvexError("This project isn't on GitHub");
      if (!Number.isInteger(issueNumber) || issueNumber < 1) {
        throw new ConvexError("Invalid issue number");
      }
    }

    const { comparison } = args;
    if (
      comparison &&
      (!/^[\w-]{8,64}$/.test(comparison.id) ||
        !parseModelRef(comparison.modelRef))
    ) {
      throw new ConvexError("Invalid comparison");
    }

    const mcpOff: Id<"mcpServers">[] = [];
    for (const serverId of new Set(args.mcpOff ?? [])) {
      const server = await ctx.db.get(serverId);
      if (server?.ownerId === ownerId) mcpOff.push(serverId);
    }

    return await ctx.db.insert("conversations", {
      projectId: args.projectId,
      ownerId,
      title: normalizeTitle(args.title),
      updatedAt: Date.now(),
      // Two tries at one task would overwrite each other on main.
      ...((args.onBranch || comparison) && { onBranch: true }),
      ...(comparison && {
        comparisonId: comparison.id,
        modelRef: comparison.modelRef,
      }),
      ...(mcpOff.length > 0 && { mcpOff }),
      ...(git &&
        issueNumber !== undefined && {
          issue: {
            number: issueNumber,
            url: `https://github.com/${git.owner}/${git.repo}/issues/${issueNumber}`,
          },
        }),
    });
  },
});

export const getById = query({
  args: { id: v.id("conversations") },
  handler: async (ctx, args) => findOwnedConversation(ctx, args.id),
});

/** A project's threads, most recently active first. */
export const listByProject = query({
  args: {
    projectId: v.id("projects"),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    await verifyProjectAccess(ctx, args.projectId);

    const result = await ctx.db
      .query("conversations")
      .withIndex("by_project_updated", (q) => q.eq("projectId", args.projectId))
      .order("desc")
      .filter((q) => q.eq(q.field("deletedAt"), undefined))
      .paginate(args.paginationOpts);
    return { ...result, page: result.page.map(toThread) };
  },
});

/**
 * The signed-in user's threads across projects, most recent first. Threads
 * created before `ownerId` existed appear once they are next used.
 */
export const listMine = query({
  args: { paginationOpts: paginationOptsValidator },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return emptyPage;

    const result = await ctx.db
      .query("conversations")
      .withIndex("by_owner_updated", (q) => q.eq("ownerId", identity.subject))
      .order("desc")
      .paginate(args.paginationOpts);
    return { ...result, page: result.page.map(toThread) };
  },
});

/** Messages of a conversation, newest first (the client reverses pages). */
export const listMessages = query({
  args: {
    conversationId: v.id("conversations"),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    if (!(await findOwnedConversation(ctx, args.conversationId))) {
      return emptyPage;
    }

    return await ctx.db
      .query("messages")
      .withIndex("by_conversation", (q) =>
        q.eq("conversationId", args.conversationId),
      )
      .order("desc")
      .paginate(args.paginationOpts);
  },
});

/** Replies scanned for the latest one with context numbers. */
const THREAD_CONTEXT_SCAN = 20;

/**
 * How full the thread's context window is, for the composer's meter: from
 * the latest assistant reply that recorded it, or null when none has (a new
 * thread, one compacted since, or replies from before it was recorded).
 */
export const threadContext = query({
  args: { conversationId: v.id("conversations") },
  handler: async (ctx, args) => {
    const conversation = await findOwnedConversation(ctx, args.conversationId);
    if (!conversation) return null;
    const recent = await ctx.db
      .query("messages")
      .withIndex("by_conversation", (q) =>
        q.eq("conversationId", args.conversationId),
      )
      .order("desc")
      .take(THREAD_CONTEXT_SCAN);
    const reply = recent.find(
      (message) =>
        message.role === "assistant" &&
        message.contextTokens !== undefined &&
        message.contextLimit !== undefined,
    );
    // Compacted since that reply: its numbers no longer describe the thread.
    if (
      reply &&
      conversation.memory &&
      conversation.memory.throughTime >= reply._creationTime
    ) {
      return null;
    }
    return reply
      ? {
          used: reply.contextTokens!,
          limit: reply.contextLimit!,
          modelId: reply.modelId ?? null,
        }
      : null;
  },
});

/** Signed URLs for a message's images, keyed by storage id. */
export const attachmentUrls = query({
  args: { messageId: v.id("messages") },
  handler: async (ctx, args) => {
    const message = await ctx.db.get(args.messageId);
    if (!message?.attachments) return {};
    await verifyProjectAccess(ctx, message.projectId);

    const entries = await Promise.all(
      message.attachments.map(
        async ({ storageId }) =>
          [storageId, await ctx.storage.getUrl(storageId)] as const,
      ),
    );
    return Object.fromEntries(entries);
  },
});

/** Step 1 of an image attachment: a short-lived URL to POST the bytes to. */
export const generateAttachmentUploadUrl = mutation({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    await verifyProjectAccess(ctx, args.projectId);
    return await ctx.storage.generateUploadUrl();
  },
});

/** Step 2 of an image attachment: binds the uploaded blob to its uploader and project. */
export const registerAttachment = mutation({
  args: { projectId: v.id("projects"), storageId: v.id("_storage") },
  handler: async (ctx, args) => {
    const { ownerId } = await verifyProjectAccess(ctx, args.projectId);
    const [stored, existing] = await Promise.all([
      ctx.db.system.get(args.storageId),
      getUpload(ctx, args.storageId),
    ]);
    if (
      !stored ||
      existing ||
      Date.now() - stored._creationTime > ATTACHMENT_UPLOAD_TTL_MS
    ) {
      throw new ConvexError(
        "The image didn't upload correctly. Attach it again.",
      );
    }
    await ctx.db.insert("uploads", {
      ownerId,
      projectId: args.projectId,
      storageId: args.storageId,
      createdAt: Date.now(),
    });
  },
});

/** Whether the caller uploaded this image to this project and hasn't sent it. */
export const ownsUpload = internalQuery({
  args: { projectId: v.id("projects"), storageId: v.id("_storage") },
  handler: async (ctx, args) => {
    const { ownerId } = await verifyProjectAccess(ctx, args.projectId);
    const upload = await getUpload(ctx, args.storageId);
    return (
      upload?.ownerId === ownerId &&
      upload.projectId === args.projectId &&
      !upload.consumed
    );
  },
});

/**
 * A second copy of an image attached in the composer, to send it in two
 * threads: each message owns its images, so deleting one keeps the other's.
 */
export const copyAttachment = action({
  args: { projectId: v.id("projects"), storageId: v.id("_storage") },
  handler: async (ctx, args): Promise<Id<"_storage">> => {
    const owned = await ctx.runQuery(internal.conversations.ownsUpload, args);
    const image = owned ? await ctx.storage.get(args.storageId) : null;
    if (!image) throw new ConvexError("Attach the image again.");
    const storageId = await ctx.storage.store(image);
    await ctx.runMutation(api.conversations.registerAttachment, {
      projectId: args.projectId,
      storageId,
    });
    return storageId;
  },
});

/** Rule files the agent will read on its next run, in prompt order. */
export const projectRules = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    await verifyProjectAccess(ctx, args.projectId);

    const found = await Promise.all(
      RULES_PATHS.map(async (path) => {
        const file = await resolvePath(ctx, args.projectId, path);
        return file?.type === "file"
          ? { path, fileId: file._id, content: file.content ?? "" }
          : null;
      }),
    );
    const active = pickActiveRules(
      found.filter((rule): rule is NonNullable<typeof rule> => rule !== null),
    );
    // What the agent reads: the same cap and truncation note as the run.
    const capped = capRules(
      active.filter((rule) => rule.content.trim().length > 0),
    );
    return active.map((rule) => {
      const read = capped.find((entry) => entry.path === rule.path);
      return {
        path: rule.path,
        fileId: rule.fileId,
        /** Empty files are skipped by the agent. */
        content: read?.content ?? "",
        truncated: read?.truncated ?? false,
      };
    });
  },
});

/** Creates `.flint/rules.md` from a starter template; returns the existing file if present. */
export const createRulesFile = mutation({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    await verifyProjectAccess(ctx, args.projectId);

    const existing = await resolvePath(ctx, args.projectId, FLINT_RULES_PATH);
    if (existing) {
      if (existing.type !== "file") {
        throw new ConvexError(`"${FLINT_RULES_PATH}" is a folder`);
      }
      return existing._id;
    }

    const { parentPath, name } = splitPath(FLINT_RULES_PATH);
    const parentId = await ensureFolder(ctx, args.projectId, parentPath);
    const now = Date.now();
    const fileId = await ctx.db.insert("files", {
      projectId: args.projectId,
      parentId,
      name,
      type: "file",
      content: RULES_TEMPLATE,
      updatedAt: now,
    });
    await ctx.db.patch(args.projectId, { updatedAt: now });
    return fileId;
  },
});

export const rename = mutation({
  args: {
    id: v.id("conversations"),
    title: v.string(),
  },
  handler: async (ctx, args) => {
    await getOwnedConversation(ctx, args.id);
    await ctx.db.patch(args.id, { title: normalizeTitle(args.title) });
  },
});

/** Pins a thread to the top of the sidebar, or unpins it. */
export const setPinned = mutation({
  args: { id: v.id("conversations"), pinned: v.boolean() },
  handler: async (ctx, args) => {
    await getOwnedConversation(ctx, args.id);
    await ctx.db.patch(args.id, {
      pinnedAt: args.pinned ? Date.now() : undefined,
    });
  },
});

/** Archives a thread (hidden from the lists and the Board) or restores it. */
export const setArchived = mutation({
  args: { id: v.id("conversations"), archived: v.boolean() },
  handler: async (ctx, args) => {
    await getOwnedConversation(ctx, args.id);
    await ctx.db.patch(args.id, {
      archivedAt: args.archived ? Date.now() : undefined,
      // An archived thread leaves the pinned list too.
      ...(args.archived && { pinnedAt: undefined }),
    });
  },
});

/**
 * Marks a thread settled (handled: out of Review, no attention badge) or
 * un-settles it. A later run un-settles it by itself; files are untouched.
 */
export const setSettled = mutation({
  args: { id: v.id("conversations"), settled: v.boolean() },
  handler: async (ctx, args) => {
    await getOwnedConversation(ctx, args.id);
    await ctx.db.patch(args.id, {
      settledAt: args.settled ? Date.now() : undefined,
    });
  },
});

/** The signed-in user's pinned threads, most recently pinned first. */
export const listPinned = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];
    const pinned = await ctx.db
      .query("conversations")
      .withIndex("by_owner_pinned", (q) =>
        q.eq("ownerId", identity.subject).gt("pinnedAt", 0),
      )
      .order("desc")
      .take(MAX_PINNED);
    return pinned.map(toThread);
  },
});

/** Moves a thread to Recently deleted, where it waits 30 days. */
export const remove = mutation({
  args: { id: v.id("conversations") },
  handler: async (ctx, args) => {
    const { conversation, ownerId } = await getOwnedConversationWithOwner(
      ctx,
      args.id,
    );
    await cancelProcessing(
      ctx,
      await getProcessingInConversation(ctx, conversation),
    );
    await ctx.db.patch(args.id, {
      deletedAt: Date.now(),
      deletedBy: ownerId,
      ownerId: undefined,
      startedBy: conversation.startedBy ?? conversation.ownerId ?? ownerId,
    });
  },
});

/**
 * "Edit from here": puts the project back the way it was before `messageId`
 * (a user message) was sent, by reverting every change the agent made from
 * that turn on, newest run first, then removes that message and everything
 * after it. The client refills the composer with the message's text.
 */
export const rewindTo = mutation({
  args: { messageId: v.id("messages") },
  handler: async (ctx, args) => {
    const message = await ctx.db.get(args.messageId);
    if (!message || message.role !== "user") {
      throw new ConvexError("Message not found");
    }
    const { conversation, ownerId } = await getOwnedConversationWithOwner(
      ctx,
      message.conversationId,
    );

    const later = await ctx.db
      .query("messages")
      .withIndex("by_conversation", (q) =>
        q
          .eq("conversationId", conversation._id)
          .gte("_creationTime", message._creationTime),
      )
      .collect();
    if (later.some((m) => m.status === "processing")) {
      throw new ConvexError(
        "The agent is still working. Stop it before editing an earlier message.",
      );
    }

    let reverted = false;
    const replies = later.filter((m) => m.role === "assistant").reverse();
    // A branch thread's runs changed its branch, not main: undo them there.
    const branch = conversation.branchId
      ? await ctx.db.get(conversation.branchId)
      : null;
    if (branch?.status === "open") {
      await undoBranchRuns(
        ctx,
        branch,
        replies.map((reply) => reply._id),
      );
    }
    for (const reply of replies) {
      const checkpoints = await ctx.db
        .query("checkpoints")
        .withIndex("by_message", (q) => q.eq("messageId", reply._id))
        .collect();
      const live = checkpoints.filter((c) => c.status !== "reverted");
      if (live.length > 0) {
        await revertCheckpoints(ctx, live);
        reverted = true;
      }
      await Promise.all(checkpoints.map((c) => ctx.db.delete(c._id)));
      const commands = await ctx.db
        .query("commands")
        .withIndex("by_message", (q) => q.eq("messageId", reply._id))
        .collect();
      await deleteCommands(ctx, ownerId, commands);
    }

    await Promise.all([
      ...later.map((m) => ctx.db.delete(m._id)),
      deleteOwnedAttachments(
        ctx,
        ownerId,
        later.flatMap((m) => m.attachments ?? []),
      ),
    ]);
    // The thread list shows the latest remaining reply's status.
    const previousReply = await ctx.db
      .query("messages")
      .withIndex("by_conversation", (q) =>
        q
          .eq("conversationId", conversation._id)
          .lt("_creationTime", message._creationTime),
      )
      .order("desc")
      .filter((q) => q.eq(q.field("role"), "assistant"))
      .first();
    await ctx.db.patch(conversation._id, {
      status: previousReply?.status,
      updatedAt: Date.now(),
      // A summary that covers a removed message would still mention it.
      ...(conversation.memory &&
        conversation.memory.throughTime >= message._creationTime && {
          memory: undefined,
        }),
    });
    if (reverted) await touchProject(ctx, conversation.projectId);

    return { content: message.content, mode: message.mode ?? "agent" };
  },
});
