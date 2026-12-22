/**
 * Trusted project functions for GitHub imports (see `convex/git.ts` for the
 * sync engine). Every function takes the server-only `internalKey` instead of
 * a Clerk session.
 */
import { v } from "convex/values";

import type { Id } from "./_generated/dataModel";
import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import {
  assertProjectRoom,
  assertStorageRoom,
  getSize,
} from "./lib/accountLimits";
import { deleteProjectFilesBatch } from "./lib/files";
import { validateInternalKey } from "./lib/guards";
import { importStatus } from "./schema";
import { reachMilestone } from "./lib/milestones";

const getProjectOrThrow = async (
  ctx: QueryCtx | MutationCtx,
  projectId: Id<"projects">,
) => {
  const project = await ctx.db.get(projectId);
  if (!project) {
    throw new Error("Project not found");
  }
  return project;
};

export const getProject = query({
  // As it came with a request: one that can't be an id is no project.
  args: { internalKey: v.string(), projectId: v.string() },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const projectId = ctx.db.normalizeId("projects", args.projectId);
    return projectId && (await ctx.db.get(projectId));
  },
});

/** Creates the empty project a repository is imported into. */
export const createImportProject = mutation({
  args: { internalKey: v.string(), ownerId: v.string(), name: v.string() },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    await assertProjectRoom(ctx, args.ownerId);
    await reachMilestone(ctx, args.ownerId, "projectAt");
    await assertStorageRoom(ctx, args.ownerId);
    return await ctx.db.insert("projects", {
      name: args.name,
      ownerId: args.ownerId,
      importStatus: "importing",
      updatedAt: Date.now(),
    });
  },
});

export const setImportStatus = mutation({
  args: {
    internalKey: v.string(),
    projectId: v.id("projects"),
    status: importStatus,
    error: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    await getProjectOrThrow(ctx, args.projectId);
    await ctx.db.patch(args.projectId, {
      importStatus: args.status,
      importError: args.error,
      updatedAt: Date.now(),
    });
  },
});

/**
 * Removes one batch of a project's files so a (re-)import starts clean.
 * Returns true once none are left; call again until it does.
 */
export const clearFiles = mutation({
  args: { internalKey: v.string(), projectId: v.id("projects") },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const done = await deleteProjectFilesBatch(ctx, args.projectId);
    const size = done && (await getSize(ctx, args.projectId));
    // What comes next must not be counted on top of what is gone.
    if (size) await ctx.db.patch(size._id, { bytes: 0 });
    return done;
  },
});

/** Throws unless `bytes` fit once the project's own files are gone. */
export const assertRoomToReplace = query({
  args: {
    internalKey: v.string(),
    projectId: v.id("projects"),
    bytes: v.number(),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const project = await getProjectOrThrow(ctx, args.projectId);
    const size = await getSize(ctx, args.projectId);
    await assertStorageRoom(
      ctx,
      project.ownerId,
      args.bytes - (size?.bytes ?? 0),
    );
  },
});

export const generateUploadUrl = mutation({
  args: { internalKey: v.string() },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    return await ctx.storage.generateUploadUrl();
  },
});
