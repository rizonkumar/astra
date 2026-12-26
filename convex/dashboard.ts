/**
 * Dashboard extras: what happened last in each project, and Duplicate.
 */
import { v } from "convex/values";

import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
  internalAction,
  internalMutation,
  mutation,
  query,
} from "./_generated/server";
import {
  assertProjectRoom,
  assertStorageRoom,
  getSize,
  takeStorage,
} from "./lib/accountLimits";
import { takeBatch } from "./lib/batches";
import { verifyProjectAccess } from "./lib/guards";
import { listProjects } from "./projects";
import { reachMilestone } from "./lib/milestones";
import { cutText } from "./lib/text";

/**
 * Per project: the latest agent thread and the last file an agent run
 * changed, for the dashboard's "last activity" line.
 */
export const activity = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return {};

    const projects = await listProjects(ctx);
    const entries = await Promise.all(
      projects.map(async ({ _id: projectId }) => {
        const thread = await ctx.db
          .query("conversations")
          .withIndex("by_project_updated", (q) => q.eq("projectId", projectId))
          .order("desc")
          .filter((q) =>
            q.and(
              q.eq(q.field("deletedAt"), undefined),
              q.eq(q.field("archivedAt"), undefined),
            ),
          )
          .first();
        if (!thread) return null;
        const edit = await ctx.db
          .query("checkpoints")
          .withIndex("by_project", (q) => q.eq("projectId", thread.projectId))
          .order("desc")
          .filter((q) => q.neq(q.field("isFolder"), true))
          .first();
        return [
          thread.projectId,
          {
            threadId: thread._id,
            threadTitle: thread.title,
            threadStatus: thread.status ?? null,
            threadUpdatedAt: thread.updatedAt,
            editedPath: edit?.path ?? null,
          },
        ] as const;
      }),
    );
    const found = entries.filter((entry) => entry !== null);
    return Object.fromEntries(found) as Record<
      Id<"projects">,
      (typeof found)[number][1]
    >;
  },
});

/** Files and folders copied per scheduled step. */
const COPY_BATCH = 200;
/** Text copied per step, both read and written in one transaction. */
const COPY_BYTES = 3 * 1024 * 1024;

/**
 * Copies a project's files into a new project named "<name> copy". The copy
 * shows as importing until every folder level and stored blob is in.
 */
export const duplicate = mutation({
  args: { id: v.id("projects") },
  handler: async (ctx, args) => {
    const { project, userId } = await verifyProjectAccess(ctx, args.id, "view");
    await assertProjectRoom(ctx, userId);
    await reachMilestone(ctx, userId, "projectAt");
    // Asked for the whole copy now: it can't stop halfway for lack of room.
    const size = await getSize(ctx, args.id);
    await assertStorageRoom(ctx, userId, size?.bytes);
    const copyId = await ctx.db.insert("projects", {
      name: cutText(`${project.name} copy`, 0, 100),
      ownerId: userId,
      template: project.template,
      settings: project.settings,
      importStatus: "importing",
      updatedAt: Date.now(),
    });
    await takeStorage(ctx, copyId, size?.bytes ?? 0);
    await ctx.scheduler.runAfter(0, internal.dashboard.copyFiles, {
      sourceId: args.id,
      targetId: copyId,
      queue: [{}],
    });
    return copyId;
  },
});

const folderPair = v.object({
  from: v.optional(v.id("files")),
  to: v.optional(v.id("files")),
  /** The folder's rows up to this creation time are copied already. */
  after: v.optional(v.number()),
});

/** Copies folder levels breadth-first, rescheduling itself in batches. */
export const copyFiles = internalMutation({
  args: {
    sourceId: v.id("projects"),
    targetId: v.id("projects"),
    queue: v.array(folderPair),
  },
  handler: async (ctx, args) => {
    const target = await ctx.db.get(args.targetId);
    if (!target) return; // The copy was deleted meanwhile.

    const queue = [...args.queue];
    let copied = 0;
    let bytes = 0;
    while (queue.length > 0 && copied < COPY_BATCH && bytes < COPY_BYTES) {
      const { from, to, after = 0 } = queue.shift()!;
      const { batch: children, done } = await takeBatch(
        ctx.db
          .query("files")
          .withIndex("by_project_parent", (q) =>
            q
              .eq("projectId", args.sourceId)
              .eq("parentId", from)
              .gt("_creationTime", after),
          ),
        COPY_BATCH - copied,
        COPY_BYTES - bytes,
      );
      if (!done) {
        queue.unshift({ from, to, after: children.at(-1)!._creationTime });
      }
      for (const child of children) {
        const id = await ctx.db.insert("files", {
          projectId: args.targetId,
          parentId: to,
          name: child.name,
          type: child.type,
          content: child.content,
          updatedAt: Date.now(),
        });
        if (child.type === "folder") queue.push({ from: child._id, to: id });
        if (child.storageId) {
          await ctx.scheduler.runAfter(0, internal.dashboard.copyBlob, {
            fileId: id,
            storageId: child.storageId,
          });
        }
        copied += 1;
        bytes += child.content?.length ?? 0;
      }
    }

    if (queue.length > 0) {
      await ctx.scheduler.runAfter(0, internal.dashboard.copyFiles, {
        ...args,
        queue,
      });
      return;
    }
    await ctx.db.patch(args.targetId, {
      importStatus: undefined,
      updatedAt: Date.now(),
    });
  },
});

/** Stores a separate copy of a binary so deleting either project is safe. */
export const copyBlob = internalAction({
  args: { fileId: v.id("files"), storageId: v.id("_storage") },
  handler: async (ctx, args) => {
    const blob = await ctx.storage.get(args.storageId);
    if (!blob) return;
    const storageId = await ctx.storage.store(blob);
    await ctx.runMutation(internal.dashboard.attachBlob, {
      fileId: args.fileId,
      storageId,
    });
  },
});

export const attachBlob = internalMutation({
  args: { fileId: v.id("files"), storageId: v.id("_storage") },
  handler: async (ctx, args) => {
    const file = await ctx.db.get(args.fileId);
    if (!file) {
      // Deleted while its copy was being made: the copy waits with it.
      const trashed = await ctx.db
        .query("trashedFiles")
        .withIndex("by_original", (q) => q.eq("originalId", args.fileId))
        .first();
      if (trashed) {
        await ctx.db.patch(trashed._id, { storageId: args.storageId });
        return;
      }
      await ctx.storage.delete(args.storageId);
      return;
    }
    await ctx.db.patch(args.fileId, { storageId: args.storageId });
  },
});
