import { ConvexError, v } from "convex/values";

import { mutation, query, type QueryCtx } from "./_generated/server";
import { verifyAuth, verifyProjectAccess } from "./lib/guards";

const projectName = (name: string) => {
  const trimmed = name.trim();
  if (!trimmed) {
    throw new ConvexError("Project name cannot be empty");
  }
  return trimmed;
};

const ownedProjects = async (ctx: QueryCtx) => {
  const identity = await verifyAuth(ctx);
  return ctx.db
    .query("projects")
    .withIndex("by_owner", (q) => q.eq("ownerId", identity.subject))
    .order("desc");
};

export const create = mutation({
  args: { name: v.string() },
  handler: async (ctx, args) => {
    const identity = await verifyAuth(ctx);
    return await ctx.db.insert("projects", {
      name: projectName(args.name),
      ownerId: identity.subject,
      updatedAt: Date.now(),
    });
  },
});

export const getPartial = query({
  args: { limit: v.number() },
  handler: async (ctx, args) => (await ownedProjects(ctx)).take(args.limit),
});

export const get = query({
  args: {},
  handler: async (ctx) => (await ownedProjects(ctx)).collect(),
});

export const getById = query({
  args: { id: v.id("projects") },
  handler: async (ctx, args) => {
    const { project } = await verifyProjectAccess(ctx, args.id);
    return project;
  },
});

export const rename = mutation({
  args: { id: v.id("projects"), name: v.string() },
  handler: async (ctx, args) => {
    await verifyProjectAccess(ctx, args.id);
    await ctx.db.patch(args.id, {
      name: projectName(args.name),
      updatedAt: Date.now(),
    });
  },
});

/** Commands the preview runs in the WebContainer. Empty strings reset to defaults. */
export const updateSettings = mutation({
  args: {
    id: v.id("projects"),
    settings: v.object({
      installCommand: v.optional(v.string()),
      devCommand: v.optional(v.string()),
    }),
  },
  handler: async (ctx, args) => {
    await verifyProjectAccess(ctx, args.id);
    await ctx.db.patch(args.id, {
      settings: {
        installCommand: args.settings.installCommand?.trim() || undefined,
        devCommand: args.settings.devCommand?.trim() || undefined,
      },
      updatedAt: Date.now(),
    });
  },
});

/** Deletes a project with its files (and stored binaries) and conversations. */
export const remove = mutation({
  args: { id: v.id("projects") },
  handler: async (ctx, args) => {
    await verifyProjectAccess(ctx, args.id);

    const files = await ctx.db
      .query("files")
      .withIndex("by_project", (q) => q.eq("projectId", args.id))
      .collect();
    for (const file of files) {
      if (file.storageId) {
        await ctx.storage.delete(file.storageId);
      }
      await ctx.db.delete(file._id);
    }

    const conversations = await ctx.db
      .query("conversations")
      .withIndex("by_project", (q) => q.eq("projectId", args.id))
      .collect();
    for (const conversation of conversations) {
      const messages = await ctx.db
        .query("messages")
        .withIndex("by_conversation", (q) =>
          q.eq("conversationId", conversation._id),
        )
        .collect();
      for (const message of messages) {
        await ctx.db.delete(message._id);
      }
      await ctx.db.delete(conversation._id);
    }

    await ctx.db.delete(args.id);
  },
});
