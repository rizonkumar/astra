/**
 * Trusted functions for the GitHub import/export Inngest jobs. Every function
 * takes the server-only `internalKey` instead of a Clerk session.
 */
import { v } from "convex/values";

import type { Doc, Id } from "./_generated/dataModel";
import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { assertValidName, touchProject } from "./lib/files";
import { validateInternalKey } from "./lib/guards";
import { exportStatus, importStatus } from "./schema";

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
  args: { internalKey: v.string(), projectId: v.id("projects") },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    return await ctx.db.get(args.projectId);
  },
});

/** Creates the empty project a repository is imported into. */
export const createImportProject = mutation({
  args: { internalKey: v.string(), ownerId: v.string(), name: v.string() },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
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

/** Omitting `status` clears the export state (the popover's "reset"). */
export const setExportStatus = mutation({
  args: {
    internalKey: v.string(),
    projectId: v.id("projects"),
    status: v.optional(exportStatus),
    repoUrl: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const project = await getProjectOrThrow(ctx, args.projectId);
    await ctx.db.patch(args.projectId, {
      exportStatus: args.status,
      exportRepoUrl: args.status
        ? (args.repoUrl ?? project.exportRepoUrl)
        : undefined,
    });
  },
});

/** Removes every file in a project so a (re-)import starts clean. */
export const clearFiles = mutation({
  args: { internalKey: v.string(), projectId: v.id("projects") },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const files = await ctx.db
      .query("files")
      .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
      .collect();
    for (const file of files) {
      if (file.storageId) {
        await ctx.storage.delete(file.storageId);
      }
      await ctx.db.delete(file._id);
    }
  },
});

/**
 * Creates folders from slash-separated paths (parents first) and returns a
 * map of path → folder id. Pass `known` from earlier batches to chain calls.
 */
export const createFolders = mutation({
  args: {
    internalKey: v.string(),
    projectId: v.id("projects"),
    paths: v.array(v.string()),
    known: v.optional(v.record(v.string(), v.id("files"))),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    await getProjectOrThrow(ctx, args.projectId);

    const ids: Record<string, Id<"files">> = { ...args.known };
    const now = Date.now();
    const sorted = [...args.paths].sort(
      (a, b) => a.split("/").length - b.split("/").length,
    );

    for (const path of sorted) {
      if (ids[path]) continue;
      const parts = path.split("/");
      const name = assertValidName(parts.pop() ?? "");
      const parentPath = parts.join("/");
      ids[path] = await ctx.db.insert("files", {
        projectId: args.projectId,
        parentId: parentPath ? ids[parentPath] : undefined,
        name,
        type: "folder",
        updatedAt: now,
      });
    }
    return ids;
  },
});

/** Bulk-creates text (`content`) or binary (`storageId`) files. */
export const createFiles = mutation({
  args: {
    internalKey: v.string(),
    projectId: v.id("projects"),
    files: v.array(
      v.object({
        parentId: v.optional(v.id("files")),
        name: v.string(),
        content: v.optional(v.string()),
        storageId: v.optional(v.id("_storage")),
      }),
    ),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    await getProjectOrThrow(ctx, args.projectId);

    const now = Date.now();
    for (const file of args.files) {
      await ctx.db.insert("files", {
        projectId: args.projectId,
        parentId: file.parentId,
        name: assertValidName(file.name),
        type: "file",
        content: file.storageId ? undefined : (file.content ?? ""),
        storageId: file.storageId,
        updatedAt: now,
      });
    }
    await touchProject(ctx, args.projectId, now);
  },
});

export const generateUploadUrl = mutation({
  args: { internalKey: v.string() },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    return await ctx.storage.generateUploadUrl();
  },
});

/**
 * Every file (not folder) in a project with its full path, text content or a
 * URL to its stored binary.
 */
export const getExportFiles = query({
  args: { internalKey: v.string(), projectId: v.id("projects") },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const files = await ctx.db
      .query("files")
      .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
      .collect();

    const byId = new Map(files.map((file) => [file._id, file]));
    const pathOf = (file: Doc<"files">): string => {
      const parent = file.parentId ? byId.get(file.parentId) : undefined;
      return parent ? `${pathOf(parent)}/${file.name}` : file.name;
    };

    return await Promise.all(
      files
        .filter((file) => file.type === "file")
        .map(async (file) => ({
          path: pathOf(file),
          content: file.content,
          storageUrl: file.storageId
            ? await ctx.storage.getUrl(file.storageId)
            : null,
        })),
    );
  },
});
