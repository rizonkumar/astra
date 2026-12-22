/**
 * "Recently deleted": projects and threads stay here for 30 days, where
 * whoever deleted them can put them back, and are then removed for good.
 */
import { ConvexError, v } from "convex/values";

import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
  internalMutation,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { getSize } from "./lib/accountLimits";
import {
  getLiveProject,
  getProjectRole,
  verifyAuth,
  verifyProjectAccess,
} from "./lib/guards";
import { deleteThread, starterOf, syncThreadLists } from "./lib/threads";
import { TRASH_DAYS } from "./lib/trashLimits";

const KEPT_MS = TRASH_DAYS * 24 * 60 * 60_000;
/** Rows listed, and removed per sweep, of each kind. */
const MAX_LISTED = 100;

const deletedProjects = (ctx: QueryCtx, ownerId: string) =>
  ctx.db
    .query("projects")
    .withIndex("by_owner_deleted", (q) =>
      q.eq("ownerId", ownerId).gt("deletedAt", 0),
    )
    .order("desc");

const deletedThreads = (ctx: QueryCtx, userId: string) =>
  ctx.db
    .query("conversations")
    .withIndex("by_deleted_by", (q) =>
      q.eq("deletedBy", userId).gt("deletedAt", 0),
    )
    .order("desc");

export const list = query({
  args: {},
  handler: async (ctx) => {
    const { subject } = await verifyAuth(ctx);
    const projects = await deletedProjects(ctx, subject).take(MAX_LISTED);
    const threads = [];
    for (const thread of await deletedThreads(ctx, subject).take(MAX_LISTED)) {
      // Threads of a deleted project come back with it.
      const project = await getLiveProject(ctx, thread.projectId);
      if (!project) continue;
      threads.push({
        _id: thread._id,
        title: thread.title,
        projectName: project.name,
        deletedAt: thread.deletedAt!,
      });
    }
    return {
      projects: projects.map((project) => ({
        _id: project._id,
        name: project.name,
        template: project.template,
        deletedAt: project.deletedAt!,
      })),
      threads,
    };
  },
});

/** The caller's own project, deleted or not. */
const getOwnProject = async (ctx: QueryCtx, id: Id<"projects">) => {
  const { subject } = await verifyAuth(ctx);
  const project = await ctx.db.get(id);
  if (project?.ownerId !== subject) {
    throw new ConvexError("Project not found");
  }
  return project;
};

/** A deleted thread the caller may bring back, with its project. */
const getDeletedThread = async (ctx: QueryCtx, id: Id<"conversations">) => {
  const { subject } = await verifyAuth(ctx);
  const thread = await ctx.db.get(id);
  if (thread?.deletedAt === undefined || thread.deletedBy !== subject) {
    throw new ConvexError("Thread not found");
  }
  const { project } = await verifyProjectAccess(ctx, thread.projectId, "edit");
  return { thread, project };
};

export const restoreProject = mutation({
  args: { id: v.id("projects") },
  handler: async (ctx, { id }) => {
    await getOwnProject(ctx, id);
    await ctx.db.patch(id, { deletedAt: undefined });
    await syncThreadLists(ctx, id);
  },
});

export const restoreThread = mutation({
  args: { id: v.id("conversations") },
  handler: async (ctx, { id }) => {
    const { thread, project } = await getDeletedThread(ctx, id);
    const starter = starterOf(thread, project);
    const stillIn = await getProjectRole(ctx, project, starter);
    await ctx.db.patch(id, {
      deletedAt: undefined,
      deletedBy: undefined,
      // Someone who left the project gets no thread of it back.
      ownerId: stillIn ? starter : undefined,
    });
  },
});

/**
 * Removes a project right away; its files (and stored binaries), messages and
 * conversations go in background batches by `projects.removeContents`.
 */
export const removeProject = async (
  ctx: MutationCtx,
  projectId: Id<"projects">,
) => {
  await ctx.db.delete(projectId);
  const size = await getSize(ctx, projectId);
  if (size) await ctx.db.delete(size._id);
  await ctx.scheduler.runAfter(0, internal.projects.removeContents, {
    projectId,
  });
};

/** Deletes one of the caller's projects for good, from the list or directly. */
export const deleteProject = mutation({
  args: { id: v.id("projects") },
  handler: async (ctx, { id }) => {
    await getOwnProject(ctx, id);
    await removeProject(ctx, id);
  },
});

export const deleteThreadForever = mutation({
  args: { id: v.id("conversations") },
  handler: async (ctx, { id }) => {
    const { thread } = await getDeletedThread(ctx, id);
    await deleteThread(ctx, thread);
  },
});

/** Deletes everything the caller deleted for good. */
export const empty = mutation({
  args: {},
  handler: async (ctx) => {
    const { subject } = await verifyAuth(ctx);
    await emptyFor(ctx, subject);
  },
});

/** The next batch of `empty`. */
export const emptyMore = internalMutation({
  args: { userId: v.string() },
  handler: (ctx, { userId }) => emptyFor(ctx, userId),
});

export const emptyFor = async (
  ctx: MutationCtx,
  userId: string,
): Promise<void> => {
  const projects = await deletedProjects(ctx, userId).take(MAX_LISTED);
  for (const { _id } of projects) await removeProject(ctx, _id);
  const threads = await deletedThreads(ctx, userId).take(MAX_LISTED);
  for (const { _id } of threads) {
    // Out of the list now; its contents go in a transaction of their own.
    await ctx.db.patch(_id, { deletedBy: undefined });
    await removeThreadLater(ctx, _id);
  }
  if (projects.length === MAX_LISTED || threads.length === MAX_LISTED) {
    await ctx.scheduler.runAfter(0, internal.trash.emptyMore, { userId });
  }
};

/** Each thread in a transaction of its own: it can have many messages. */
const removeThreadLater = (ctx: MutationCtx, id: Id<"conversations">) =>
  ctx.scheduler.runAfter(0, internal.trash.removeThread, { id });

export const removeThread = internalMutation({
  args: { id: v.id("conversations") },
  handler: async (ctx, { id }): Promise<void> => {
    const thread = await ctx.db.get(id);
    // Restored, or removed with its project, since this was scheduled.
    if (thread?.deletedAt === undefined) return;
    await deleteThread(ctx, thread);
  },
});

/** Later batches of `syncThreadLists`. */
export const syncLists = internalMutation({
  args: { projectId: v.id("projects"), cursor: v.string() },
  handler: (ctx, { projectId, cursor }) =>
    syncThreadLists(ctx, projectId, cursor),
});

/** Cron: removes what was deleted more than 30 days ago. */
export const purge = internalMutation({
  args: {},
  handler: async (ctx): Promise<void> => {
    const cutoff = Date.now() - KEPT_MS;
    const projects = await ctx.db
      .query("projects")
      .withIndex("by_deleted", (q) =>
        q.gt("deletedAt", 0).lt("deletedAt", cutoff),
      )
      .take(MAX_LISTED);
    for (const { _id } of projects) await removeProject(ctx, _id);
    const threads = await ctx.db
      .query("conversations")
      .withIndex("by_deleted", (q) =>
        q.gt("deletedAt", 0).lt("deletedAt", cutoff),
      )
      .take(MAX_LISTED);
    for (const { _id } of threads) await removeThreadLater(ctx, _id);
  },
});
