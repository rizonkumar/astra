/** Keeps `projectSizes` right, and removes uploads nobody used. */
import { v } from "convex/values";

import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import {
  internalMutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import {
  countProjects,
  getSize,
  maxProjects,
  maxStorageBytes,
  measureSoon,
  usedStorage,
} from "./lib/accountLimits";
import { verifyAuth } from "./lib/guards";
import { backsFile, getUpload } from "./lib/uploads";

const HOUR_MS = 60 * 60_000;
const DAY_MS = 24 * HOUR_MS;
/** Documents looked at per step. */
const BATCH = 200;
const BATCH_BYTES = 4 * 1024 * 1024;

/** What the signed-in user has and may have, for Settings. */
export const mine = query({
  args: {},
  handler: async (ctx) => {
    const { subject } = await verifyAuth(ctx);
    return {
      projects: await countProjects(ctx, subject),
      maxProjects: maxProjects(),
      bytes: await usedStorage(ctx, subject),
      maxBytes: maxStorageBytes(),
    };
  },
});

const blobSize = async (
  ctx: QueryCtx,
  storageId: Doc<"uploads">["storageId"],
) => (await ctx.db.system.get(storageId))?.size ?? 0;

/** Text, or a stored file that has no `uploads` row to count it by. */
const fileSize = async (
  ctx: QueryCtx,
  file: Pick<Doc<"files">, "content" | "storageId">,
) => {
  if (!file.storageId) return file.content?.length ?? 0;
  return (await getUpload(ctx, file.storageId))
    ? 0
    : await blobSize(ctx, file.storageId);
};

const saveSize = async (
  ctx: MutationCtx,
  { _id: projectId, ownerId }: Doc<"projects">,
  bytes: number,
) => {
  const fields = { ownerId, bytes, measuring: undefined };
  const size = await getSize(ctx, projectId);
  if (size) await ctx.db.patch(size._id, fields);
  else await ctx.db.insert("projectSizes", { projectId, ...fields });
};

/**
 * Adds up a project's files, then its deleted ones, then its uploads, a batch
 * at a time.
 */
export const measure = internalMutation({
  args: {
    projectId: v.id("projects"),
    of: v.union(v.literal("files"), v.literal("trash"), v.literal("uploads")),
    cursor: v.union(v.string(), v.null()),
    bytes: v.number(),
  },
  handler: async (ctx, args): Promise<void> => {
    const { projectId, of, cursor } = args;
    const project = await ctx.db.get(projectId);
    if (!project) {
      const size = await getSize(ctx, projectId);
      if (size) await ctx.db.delete(size._id);
      return;
    }
    let { bytes } = args;
    const page = { cursor, numItems: BATCH, maximumBytesRead: BATCH_BYTES };
    const next = (step: { of: typeof of; cursor: string | null }) =>
      ctx.scheduler.runAfter(0, internal.storage.measure, {
        projectId,
        bytes,
        ...step,
      });
    if (of === "files") {
      const files = await ctx.db
        .query("files")
        .withIndex("by_project", (q) => q.eq("projectId", projectId))
        .paginate(page);
      for (const file of files.page) bytes += await fileSize(ctx, file);
      await next(
        files.isDone
          ? { of: "trash", cursor: null }
          : { of, cursor: files.continueCursor },
      );
      return;
    }
    // What can still be restored takes its room until it is gone for good.
    if (of === "trash") {
      const trashed = await ctx.db
        .query("trashedFiles")
        .withIndex("by_project", (q) => q.eq("projectId", projectId))
        .paginate(page);
      for (const file of trashed.page) bytes += await fileSize(ctx, file);
      await next(
        trashed.isDone
          ? { of: "uploads", cursor: null }
          : { of, cursor: trashed.continueCursor },
      );
      return;
    }
    const uploads = await ctx.db
      .query("uploads")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .paginate(page);
    for (const { storageId } of uploads.page) {
      bytes += await blobSize(ctx, storageId);
    }
    if (uploads.isDone) await saveSize(ctx, project, bytes);
    else await next({ of, cursor: uploads.continueCursor });
  },
});

/**
 * Cron: measures the projects that changed in the last day. Run it once with
 * `{ "since": 0 }` to measure every project.
 */
export const measureChanged = internalMutation({
  args: { since: v.optional(v.number()), cursor: v.optional(v.string()) },
  handler: async (ctx, args): Promise<void> => {
    // An hour more than the cron's interval, so nothing falls in between.
    const since = args.since ?? Date.now() - DAY_MS - HOUR_MS;
    const { page, isDone, continueCursor } = await ctx.db
      .query("projects")
      .withIndex("by_updated", (q) => q.gte("updatedAt", since))
      .paginate({ cursor: args.cursor ?? null, numItems: BATCH });
    for (const { _id: projectId } of page) {
      await ctx.scheduler.runAfter(0, internal.storage.measure, {
        projectId,
        of: "files",
        cursor: null,
        bytes: 0,
      });
    }
    if (!isDone) {
      await ctx.scheduler.runAfter(0, internal.storage.measureChanged, {
        since,
        cursor: continueCursor,
      });
    }
  },
});

/**
 * Cron: deletes what was uploaded one to three days ago and never became a
 * file or an attached image. It looks no further back, so a stored file from
 * before uploads were recorded is never taken for one of these.
 */
export const removeUnused = internalMutation({
  args: { after: v.optional(v.number()) },
  handler: async (ctx, args): Promise<void> => {
    const now = Date.now();
    const after = args.after ?? now - 3 * DAY_MS;
    const stored = await ctx.db.system
      .query("_storage")
      .withIndex("by_creation_time", (q) =>
        q.gt("_creationTime", after).lt("_creationTime", now - DAY_MS),
      )
      .take(BATCH);
    for (const { _id: storageId } of stored) {
      const upload = await getUpload(ctx, storageId);
      // Attached in the composer but never sent; it is too old to send now.
      if (upload?.consumed || (await backsFile(ctx, storageId))) continue;
      await ctx.storage.delete(storageId);
      if (upload) {
        await ctx.db.delete(upload._id);
        await measureSoon(ctx, upload.projectId);
      }
    }
    if (stored.length === BATCH) {
      await ctx.scheduler.runAfter(0, internal.storage.removeUnused, {
        after: stored.at(-1)!._creationTime,
      });
    }
  },
});
