/**
 * Trusted functions for the GitHub import/export Inngest jobs. Every function
 * takes the server-only `internalKey` instead of a Clerk session.
 */
import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";

import type { Doc, Id } from "./_generated/dataModel";
import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import {
  assertValidName,
  deleteProjectFilesBatch,
  touchProject,
} from "./lib/files";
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

/**
 * Removes one batch of a project's files so a (re-)import starts clean.
 * Returns true once none are left; call again until it does.
 */
export const clearFiles = mutation({
  args: { internalKey: v.string(), projectId: v.id("projects") },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    return await deleteProjectFilesBatch(ctx, args.projectId);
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
 * One page of a project's files (folders are skipped) with their full path,
 * text content or a URL to the stored binary. Page through with
 * `continueCursor` until `isDone`; bound pages with `maximumBytesRead`.
 */
export const getExportFiles = query({
  args: {
    internalKey: v.string(),
    projectId: v.id("projects"),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const { page, isDone, continueCursor } = await ctx.db
      .query("files")
      .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
      .paginate(args.paginationOpts);

    const folderPaths = new Map<Id<"files">, Promise<string>>();
    const folderPath = (folderId: Id<"files">) => {
      let path = folderPaths.get(folderId);
      if (!path) {
        path = ctx.db.get(folderId).then((folder) => pathOf(folder));
        folderPaths.set(folderId, path);
      }
      return path;
    };
    const pathOf = async (file: Doc<"files"> | null): Promise<string> => {
      if (!file) return "";
      if (!file.parentId) return file.name;
      const parentPath = await folderPath(file.parentId);
      return parentPath ? `${parentPath}/${file.name}` : file.name;
    };

    const files = await Promise.all(
      page
        .filter((file) => file.type === "file")
        .map(async (file) => ({
          path: await pathOf(file),
          content: file.content,
          storageUrl: file.storageId
            ? await ctx.storage.getUrl(file.storageId)
            : null,
        })),
    );
    return { files, isDone, continueCursor };
  },
});
