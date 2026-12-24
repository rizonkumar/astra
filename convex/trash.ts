/**
 * "Recently deleted": projects, threads and files stay here for 30 days, where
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
import { takeBatch } from "./lib/batches";
import {
  createBudget,
  isSpent,
  removeEntry,
  restoreEntry,
  restoreWithin,
} from "./lib/fileTrash";
import { touchProject } from "./lib/files";
import {
  getLiveProject,
  getProjectRole,
  verifyAuth,
  verifyProjectAccess,
} from "./lib/guards";
import {
  deleteThread,
  holdRestored,
  MAX_THREAD_GROUP,
  starterOf,
  syncThreadLists,
} from "./lib/threads";
import { TRASH_DAYS } from "./lib/trashLimits";
import { deleteUnbackedBlob } from "./lib/uploads";

const KEPT_MS = TRASH_DAYS * 24 * 60 * 60_000;
/** Rows listed, and removed per sweep, of each kind. */
const MAX_LISTED = 100;
/** Deleted files listed: as many as one group action can delete at once. */
const MAX_FILES_LISTED = 500;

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

/**
 * Deleted files someone may restore, newest first: what they deleted and what
 * others deleted from their projects, in projects they can still edit.
 */
const deletedFiles = async (ctx: QueryCtx, userId: string, max: number) => {
  const [mine, inMine] = await Promise.all([
    ctx.db
      .query("fileTrash")
      .withIndex("by_deleted_by", (q) => q.eq("deletedBy", userId))
      .order("desc")
      .take(max),
    ctx.db
      .query("fileTrash")
      .withIndex("by_owner", (q) => q.eq("ownerId", userId))
      .order("desc")
      .take(max),
  ]);
  const entries = new Map(
    [...mine, ...inMine].map((entry) => [entry._id, entry]),
  );
  /** Names of the projects the user can edit; null for the others. */
  const names = new Map<Id<"projects">, string | null>();
  const files = [];
  for (const entry of entries.values()) {
    let projectName = names.get(entry.projectId);
    if (projectName === undefined) {
      // Files of a deleted project come back with it.
      const project = await getLiveProject(ctx, entry.projectId);
      const role = project && (await getProjectRole(ctx, project, userId));
      projectName = project && role && role !== "viewer" ? project.name : null;
      names.set(entry.projectId, projectName);
    }
    if (projectName !== null) files.push({ entry, projectName });
  }
  return {
    files: files.sort((a, b) => b.entry.deletedAt - a.entry.deletedAt),
    /** More deletions than were looked at. */
    more: mine.length === max || inMine.length === max,
  };
};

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
      files: (await deletedFiles(ctx, subject, MAX_FILES_LISTED)).files.map(
        ({ entry, projectName }) => ({
          _id: entry._id,
          name: entry.name,
          path: entry.path,
          type: entry.type,
          projectName,
          deletedAt: entry.deletedAt,
        }),
      ),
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
    await holdRestored(
      ctx,
      await ctx.db
        .query("queuedMessages")
        .withIndex("by_project", (q) => q.eq("projectId", id))
        .collect(),
    );
    await syncThreadLists(ctx, id);
  },
});

const putThreadBack = async (ctx: MutationCtx, id: Id<"conversations">) => {
  const { thread, project } = await getDeletedThread(ctx, id);
  const starter = starterOf(thread, project);
  const stillIn = await getProjectRole(ctx, project, starter);
  await ctx.db.patch(id, {
    deletedAt: undefined,
    deletedBy: undefined,
    // Someone who left the project gets no thread of it back.
    ownerId: stillIn ? starter : undefined,
  });
  await holdRestored(
    ctx,
    await ctx.db
      .query("queuedMessages")
      .withIndex("by_conversation", (q) => q.eq("conversationId", id))
      .collect(),
  );
};

export const restoreThread = mutation({
  args: { id: v.id("conversations") },
  handler: (ctx, { id }) => putThreadBack(ctx, id),
});

/** Threads put back per transaction: each can have messages waiting. */
const THREADS_RESTORED = 25;

/** Puts several threads back, as the Undo of a group delete does. */
export const restoreThreads = mutation({
  args: { ids: v.array(v.id("conversations")) },
  handler: async (ctx, { ids }) => {
    if (ids.length > MAX_THREAD_GROUP) {
      throw new ConvexError("That's too much to restore at once");
    }
    let restored = 0;
    for (const id of ids.slice(0, THREADS_RESTORED)) {
      const thread = await ctx.db.get(id);
      // Restored or removed one by one since: nothing left to do.
      if (thread?.deletedAt === undefined || !thread.deletedBy) continue;
      await putThreadBack(ctx, id);
      restored += 1;
    }
    return { restored, rest: ids.slice(THREADS_RESTORED) };
  },
});

/** A deleted file the caller may bring back or remove. */
const getDeletedFile = async (ctx: QueryCtx, id: Id<"fileTrash">) => {
  const { subject } = await verifyAuth(ctx);
  const entry = await ctx.db.get(id);
  if (!entry || ![entry.deletedBy, entry.ownerId].includes(subject)) {
    throw new ConvexError("That was deleted for good");
  }
  await verifyProjectAccess(ctx, entry.projectId, "edit");
  return entry;
};

/** Resolves to the name it came back under. */
export const restoreFile = mutation({
  args: { id: v.id("fileTrash") },
  handler: async (ctx, { id }) => {
    const entry = await getDeletedFile(ctx, id);
    const restored = await restoreEntry(ctx, entry);
    await touchProject(ctx, entry.projectId);
    return restored;
  },
});

/**
 * Puts several deletions back, as the Undo of a group delete does. Like
 * `files.deleteFiles` it stops before it gets too big and returns the `rest`.
 */
export const restoreFiles = mutation({
  args: { ids: v.array(v.id("fileTrash")) },
  handler: async (ctx, { ids }) => {
    if (ids.length > MAX_FILES_LISTED) {
      throw new ConvexError("That's too much to restore at once");
    }
    const budget = createBudget();
    const projects = new Set<Id<"projects">>();
    let restored = 0;
    let next = 0;
    for (; next < ids.length && !isSpent(budget); next++) {
      // Restored or removed one by one since: nothing left to do.
      if (!(await ctx.db.get(ids[next]))) continue;
      const entry = await getDeletedFile(ctx, ids[next]);
      if (!(await restoreWithin(ctx, entry, budget))) break;
      projects.add(entry.projectId);
      restored += 1;
    }
    for (const projectId of projects) await touchProject(ctx, projectId);
    return { restored, rest: ids.slice(next) };
  },
});

export const deleteFileForever = mutation({
  args: { id: v.id("fileTrash") },
  handler: async (ctx, { id }) => {
    await removeEntry(ctx, await getDeletedFile(ctx, id));
  },
});

/** The stored contents and history of a removed deletion, in batches. */
export const removeFileRows = internalMutation({
  args: { trashId: v.id("fileTrash") },
  handler: async (ctx, { trashId }): Promise<void> => {
    const { batch, done } = await takeBatch(
      ctx.db
        .query("trashedFiles")
        .withIndex("by_trash", (q) => q.eq("trashId", trashId)),
      200,
    );
    for (const row of batch) {
      await ctx.db.delete(row._id);
      if (row.storageId) await deleteUnbackedBlob(ctx, row.storageId);
    }
    const fileIds = batch
      .filter((row) => row.type === "file")
      .map((row) => row.originalId);
    if (fileIds.length > 0) {
      await ctx.scheduler.runAfter(0, internal.history.purgeVersions, {
        fileIds,
      });
    }
    if (!done) {
      await ctx.scheduler.runAfter(0, internal.trash.removeFileRows, {
        trashId,
      });
    }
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
    await emptyFilesFor(ctx, subject);
  },
});

/** The next batch of the files `empty` deletes. */
export const emptyFiles = internalMutation({
  args: { userId: v.string() },
  handler: (ctx, { userId }) => emptyFilesFor(ctx, userId),
});

/**
 * Not part of `emptyFor`: deleting an account leaves what it deleted in other
 * people's projects for their owners to restore.
 */
const emptyFilesFor = async (
  ctx: MutationCtx,
  userId: string,
): Promise<void> => {
  const { files, more } = await deletedFiles(ctx, userId, MAX_LISTED);
  for (const { entry } of files) await removeEntry(ctx, entry);
  // Only while this removes some, so the next step sees further.
  if (more && files.length > 0) {
    await ctx.scheduler.runAfter(0, internal.trash.emptyFiles, { userId });
  }
};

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
    await ctx.scheduler.runAfter(0, internal.trash.purgeFiles, {});
  },
});

/** The deleted files of `purge`, all of them, a batch at a time. */
export const purgeFiles = internalMutation({
  args: {},
  handler: async (ctx): Promise<void> => {
    const files = await ctx.db
      .query("fileTrash")
      .withIndex("by_deleted", (q) => q.lt("deletedAt", Date.now() - KEPT_MS))
      .take(MAX_LISTED);
    for (const entry of files) await removeEntry(ctx, entry);
    if (files.length === MAX_LISTED) {
      await ctx.scheduler.runAfter(0, internal.trash.purgeFiles, {});
    }
  },
});
