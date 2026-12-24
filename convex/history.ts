/** Per-file version history for the History panel: list, inspect, restore. */
import { paginationOptsValidator } from "convex/server";
import { ConvexError, v } from "convex/values";

import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
  internalMutation,
  mutation,
  query,
  type QueryCtx,
} from "./_generated/server";
import { takeBatch } from "./lib/batches";
import { touchProject } from "./lib/files";
import {
  verifyAuth,
  verifyProjectAccess,
  type ProjectNeed,
} from "./lib/guards";
import { blameOf, type BlameRun, type BlameStep } from "./lib/blame";
import { MAX_VERSIONS_PER_FILE, recordVersion } from "./lib/versions";

const requireVersion = async (
  ctx: QueryCtx,
  versionId: Id<"fileVersions">,
  need: ProjectNeed,
) => {
  await verifyAuth(ctx);
  const version = await ctx.db.get(versionId);
  if (!version) throw new ConvexError("Version not found");
  await verifyProjectAccess(ctx, version.projectId, need);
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
    await verifyProjectAccess(ctx, file.projectId, "view");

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
        userId: version.userId ?? null,
        size: version.content.length,
      })),
    };
  },
});

export const getVersion = query({
  args: { versionId: v.id("fileVersions") },
  handler: async (ctx, args) => {
    const version = await requireVersion(ctx, args.versionId, "view");
    // A deleted file's text isn't shown, though its history is still kept.
    if (!(await ctx.db.get(version.fileId))) {
      throw new ConvexError("This file was deleted");
    }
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
/**
 * Puts a version's text back. Returns the version that holds the text it
 * replaced, to undo this with, or null when there is none to go back to.
 */
export const restoreVersion = mutation({
  args: { versionId: v.id("fileVersions") },
  handler: async (ctx, args): Promise<Id<"fileVersions"> | null> => {
    const version = await requireVersion(ctx, args.versionId, "edit");
    const file = await ctx.db.get(version.fileId);
    if (!file) throw new ConvexError("This file was deleted");
    if (file.storageId) throw new ConvexError("Binary files have no history");

    const current = file.content ?? "";
    if (current === version.content) return null;

    await recordVersion(ctx, file, current, "restore");
    const kept = await ctx.db
      .query("fileVersions")
      .withIndex("by_file_created", (q) => q.eq("fileId", file._id))
      .order("desc")
      .first();

    const now = Date.now();
    await ctx.db.patch(file._id, { content: version.content, updatedAt: now });
    await touchProject(ctx, file.projectId, now);
    // A text too long for the history was not kept.
    return kept?.content === current ? kept._id : null;
  },
});

/** Text one blame reads; older versions of a big file are left out. */
const MAX_BLAME_CHARS = 2_000_000;

/**
 * Who last changed each line of a file's current text, as runs of lines from
 * the top. Null for files without versions of their own (binary, too large).
 */
export const blame = query({
  args: { fileId: v.id("files") },
  handler: async (ctx, { fileId }): Promise<BlameRun[] | null> => {
    await verifyAuth(ctx);
    const file = await ctx.db.get(fileId);
    if (!file) return null;
    await verifyProjectAccess(ctx, file.projectId, "view");
    if (file.type !== "file" || file.storageId) return null;

    const content = file.content ?? "";
    // The text now; the same as the newest version unless something changed
    // the file without recording it.
    const steps: BlameStep[] = [
      { content, source: "other", userId: null, createdAt: file.updatedAt },
    ];
    let chars = content.length;
    let complete = true;
    const versions = ctx.db
      .query("fileVersions")
      .withIndex("by_file_created", (q) => q.eq("fileId", fileId))
      .order("desc");
    for await (const version of versions) {
      chars += version.content.length;
      if (chars > MAX_BLAME_CHARS) {
        complete = false;
        break;
      }
      steps.push({
        content: version.content,
        source: version.source,
        userId: version.userId ?? null,
        createdAt: version.createdAt,
      });
    }
    // Older versions were pruned, so the first one kept isn't the beginning.
    if (steps.length > MAX_VERSIONS_PER_FILE) complete = false;
    return blameOf(steps.reverse(), complete);
  },
});

/** Hands a restored file's saved versions to its new id, in batches. */
export const moveVersions = internalMutation({
  args: {
    moves: v.array(v.object({ from: v.id("files"), to: v.id("files") })),
  },
  handler: async (ctx, { moves }): Promise<void> => {
    const [move, ...rest] = moves;
    if (!move) return;
    const { batch, done } = await takeBatch(
      ctx.db
        .query("fileVersions")
        .withIndex("by_file_created", (q) => q.eq("fileId", move.from)),
      200,
    );
    await Promise.all(
      batch.map((version) => ctx.db.patch(version._id, { fileId: move.to })),
    );
    const left = done ? rest : moves;
    if (left.length > 0) {
      await ctx.scheduler.runAfter(0, internal.history.moveVersions, {
        moves: left,
      });
    }
  },
});

/** Deletes the saved versions of deleted files, in batches. */
export const purgeVersions = internalMutation({
  args: { fileIds: v.array(v.id("files")) },
  handler: async (ctx, { fileIds }): Promise<void> => {
    const [fileId, ...rest] = fileIds;
    if (!fileId) return;
    const { batch, done } = await takeBatch(
      ctx.db
        .query("fileVersions")
        .withIndex("by_file_created", (q) => q.eq("fileId", fileId)),
      200,
    );
    await Promise.all(batch.map((version) => ctx.db.delete(version._id)));
    const left = done ? rest : fileIds;
    if (left.length > 0) {
      await ctx.scheduler.runAfter(0, internal.history.purgeVersions, {
        fileIds: left,
      });
    }
  },
});
