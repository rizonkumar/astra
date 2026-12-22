/**
 * A project's environment variables. The Next.js server encrypts them all as
 * one payload (`src/lib/crypto.ts`), like provider keys; Convex only knows
 * their names. They never go into exports, shares, GitHub or a duplicate.
 */
import { ConvexError, v } from "convex/values";

import type { Id } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { validateInternalKey, verifyProjectAccess } from "./lib/guards";

const MAX_NAMES = 100;
/** 64,000 characters of up to 3 bytes, in base64. */
const MAX_PAYLOAD = 300_000;

const findEnv = (ctx: QueryCtx, projectId: Id<"projects">) =>
  ctx.db
    .query("projectEnv")
    .withIndex("by_project", (q) => q.eq("projectId", projectId))
    .unique();

/** The variables' names and when they last changed; null when there are none. */
export const summary = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    await verifyProjectAccess(ctx, args.projectId);
    const row = await findEnv(ctx, args.projectId);
    return row && { names: row.names, updatedAt: row.updatedAt };
  },
});

export const getForServer = query({
  args: { internalKey: v.string(), projectId: v.id("projects") },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const row = await findEnv(ctx, args.projectId);
    return row && { names: row.names, encrypted: row.encrypted };
  },
});

/** Replaces the project's variables; no names removes them all. */
export const setForServer = mutation({
  args: {
    internalKey: v.string(),
    ownerId: v.string(),
    projectId: v.id("projects"),
    names: v.array(v.string()),
    encrypted: v.string(),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const project = await ctx.db.get("projects", args.projectId);
    if (!project || project.ownerId !== args.ownerId) {
      throw new ConvexError("Project not found");
    }
    if (args.names.length > MAX_NAMES || args.encrypted.length > MAX_PAYLOAD) {
      throw new ConvexError("Too many environment variables");
    }
    const row = await findEnv(ctx, args.projectId);
    if (args.names.length === 0) {
      if (row) await ctx.db.delete("projectEnv", row._id);
      return;
    }
    const fields = {
      names: args.names,
      encrypted: args.encrypted,
      updatedAt: Date.now(),
    };
    if (row) await ctx.db.patch("projectEnv", row._id, fields);
    else {
      await ctx.db.insert("projectEnv", {
        projectId: args.projectId,
        ...fields,
      });
    }
  },
});
