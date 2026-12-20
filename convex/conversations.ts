import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";

import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { verifyProjectAccess } from "./lib/guards";

const MAX_TITLE_LENGTH = 80;
const MAX_MENTION_RESULTS = 12;

const normalizeTitle = (title: string) => {
  const trimmed = title.trim().slice(0, MAX_TITLE_LENGTH);
  if (!trimmed) {
    throw new Error("Title cannot be empty");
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
  const conversation = await ctx.db.get(conversationId);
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
    throw new Error("Conversation not found");
  }
  return conversation;
};

/** Thread list row: the conversation without anything heavy. */
const toThread = (conversation: Doc<"conversations">) => ({
  _id: conversation._id,
  projectId: conversation.projectId,
  title: conversation.title,
  updatedAt: conversation.updatedAt,
  status: conversation.status ?? null,
});

const emptyPage = { page: [], isDone: true, continueCursor: "" };

export const create = mutation({
  args: {
    projectId: v.id("projects"),
    title: v.string(),
  },
  handler: async (ctx, args) => {
    const { ownerId } = await verifyProjectAccess(ctx, args.projectId);

    return await ctx.db.insert("conversations", {
      projectId: args.projectId,
      ownerId,
      title: normalizeTitle(args.title),
      updatedAt: Date.now(),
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

/**
 * File paths matching `search`, for @-mentions in the composer. Uses the name
 * search index and returns paths only, never contents.
 */
export const mentionableFiles = query({
  args: { projectId: v.id("projects"), search: v.string() },
  handler: async (ctx, args) => {
    await verifyProjectAccess(ctx, args.projectId);

    const search = args.search.trim().toLowerCase();
    const name = search.split("/").pop() ?? "";
    if (!name) return [];

    const files = await ctx.db
      .query("files")
      .withSearchIndex("search_name", (q) =>
        q
          .search("name", name)
          .eq("projectId", args.projectId)
          .eq("type", "file"),
      )
      .take(MAX_MENTION_RESULTS * 2);

    // Matches usually share folders; read each ancestor once.
    const folders = new Map<Id<"files">, Promise<Doc<"files"> | null>>();
    const getFolder = (id: Id<"files">) => {
      let folder = folders.get(id);
      if (!folder) {
        folder = ctx.db.get(id);
        folders.set(id, folder);
      }
      return folder;
    };

    const paths = await Promise.all(
      files.map(async (file) => {
        const names = [file.name];
        let parentId = file.parentId;
        while (parentId) {
          const parent = await getFolder(parentId);
          if (!parent) break;
          names.unshift(parent.name);
          parentId = parent.parentId;
        }
        return names.join("/");
      }),
    );

    return paths
      .filter((path) => path.toLowerCase().includes(search))
      .slice(0, MAX_MENTION_RESULTS);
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

/** Deletes a conversation with its messages and review checkpoints. */
export const remove = mutation({
  args: { id: v.id("conversations") },
  handler: async (ctx, args) => {
    await getOwnedConversation(ctx, args.id);

    const [messages, checkpoints] = await Promise.all([
      ctx.db
        .query("messages")
        .withIndex("by_conversation", (q) => q.eq("conversationId", args.id))
        .collect(),
      ctx.db
        .query("checkpoints")
        .withIndex("by_conversation", (q) => q.eq("conversationId", args.id))
        .collect(),
    ]);

    await Promise.all([
      ...messages.map((message) => ctx.db.delete(message._id)),
      ...checkpoints.map((checkpoint) => ctx.db.delete(checkpoint._id)),
    ]);
    await ctx.db.delete(args.id);
  },
});
