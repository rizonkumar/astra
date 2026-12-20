import { v } from "convex/values";

import type { Id } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { verifyProjectAccess } from "./lib/guards";

const MAX_TITLE_LENGTH = 80;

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

export const create = mutation({
  args: {
    projectId: v.id("projects"),
    title: v.string(),
  },
  handler: async (ctx, args) => {
    await verifyProjectAccess(ctx, args.projectId);

    return await ctx.db.insert("conversations", {
      projectId: args.projectId,
      title: normalizeTitle(args.title),
      updatedAt: Date.now(),
    });
  },
});

export const getById = query({
  args: { id: v.id("conversations") },
  handler: async (ctx, args) => findOwnedConversation(ctx, args.id),
});

/** Conversations for a project, most recently active first. */
export const getByProject = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    await verifyProjectAccess(ctx, args.projectId);

    const conversations = await ctx.db
      .query("conversations")
      .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
      .collect();

    return conversations.sort((a, b) => b.updatedAt - a.updatedAt);
  },
});

export const getMessages = query({
  args: { conversationId: v.id("conversations") },
  handler: async (ctx, args) => {
    if (!(await findOwnedConversation(ctx, args.conversationId))) return [];

    return await ctx.db
      .query("messages")
      .withIndex("by_conversation", (q) =>
        q.eq("conversationId", args.conversationId),
      )
      .order("asc")
      .collect();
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

/** Deletes a conversation and all of its messages. */
export const remove = mutation({
  args: { id: v.id("conversations") },
  handler: async (ctx, args) => {
    await getOwnedConversation(ctx, args.id);

    const messages = await ctx.db
      .query("messages")
      .withIndex("by_conversation", (q) => q.eq("conversationId", args.id))
      .collect();

    await Promise.all(messages.map((message) => ctx.db.delete(message._id)));
    await ctx.db.delete(args.id);
  },
});
