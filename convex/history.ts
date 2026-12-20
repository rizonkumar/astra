/** Per-file version history for the History panel: list, inspect, restore. */
import { paginationOptsValidator } from "convex/server";
import { ConvexError, v } from "convex/values";

import type { Id } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { touchProject } from "./lib/files";
import { verifyAuth, verifyProjectAccess } from "./lib/guards";
import { recordVersion } from "./lib/versions";

const requireOwnedVersion = async (
  ctx: QueryCtx,
  versionId: Id<"fileVersions">,
) => {
  await verifyAuth(ctx);
  const version = await ctx.db.get(versionId);
  if (!version) throw new ConvexError("Version not found");
  await verifyProjectAccess(ctx, version.projectId);
  return version;
};

/**
 * Newest first. Contents are left out; `size` is the text length in
 * characters. A deleted file has an empty history rather than an error.
 */
export const listVersions = query({
  args: { fileId: v.id("files"), paginationOpts: paginationOptsValidator },
  handler: async (ctx, args) => {
    await verifyAuth(ctx);
    const file = await ctx.db.get(args.fileId);
    if (!file) return { page: [], isDone: true, continueCursor: "" };
    await verifyProjectAccess(ctx, file.projectId);

    const result = await ctx.db
      .query("fileVersions")
      .withIndex("by_file_created", (q) => q.eq("fileId", args.fileId))
      .order("desc")
      .paginate(args.paginationOpts);
    return {
      ...result,
      page: result.page.map((version) => ({
        _id: version._id,
        createdAt: version.createdAt,
        source: version.source,
        size: version.content.length,
      })),
    };
  },
});

export const getVersion = query({
  args: { versionId: v.id("fileVersions") },
  handler: async (ctx, args) => {
    const version = await requireOwnedVersion(ctx, args.versionId);
    return {
      _id: version._id,
      fileId: version.fileId,
      createdAt: version.createdAt,
      source: version.source,
      content: version.content,
    };
  },
});

/**
 * Writes a version back into its file. The current text is first saved as a
 * "restore" version (unless it already is the newest), so a restore can be undone.
 */
export const restoreVersion = mutation({
  args: { versionId: v.id("fileVersions") },
  handler: async (ctx, args) => {
    const version = await requireOwnedVersion(ctx, args.versionId);
    const file = await ctx.db.get(version.fileId);
    if (!file) throw new ConvexError("This file was deleted");
    if (file.storageId) throw new ConvexError("Binary files have no history");

    const current = file.content ?? "";
    if (current === version.content) return;

    await recordVersion(ctx, file, current, "restore");

    const now = Date.now();
    await ctx.db.patch(file._id, { content: version.content, updatedAt: now });
    await touchProject(ctx, file.projectId, now);
  },
});
