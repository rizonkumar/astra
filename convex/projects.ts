import { ConvexError, v } from "convex/values";

import { internal } from "./_generated/api";
import type { Id, TableNames } from "./_generated/dataModel";
import {
  internalMutation,
  mutation,
  query,
  type QueryCtx,
} from "./_generated/server";
import { isTemplateId } from "../src/features/templates/catalog";
import { STARTERS } from "../src/features/templates/registry";
import { deleteProjectFilesBatch } from "./lib/files";
import { verifyAuth, verifyProjectAccess } from "./lib/guards";
import { ensureFolder, splitPath } from "./lib/paths";
import { cancelProcessing, getProcessingInProject } from "./lib/stopRuns";
import { syncThreadLists } from "./lib/threads";

const projectName = (name: string) => {
  const trimmed = name.trim();
  if (!trimmed) {
    throw new ConvexError("Project name cannot be empty");
  }
  return trimmed;
};

const ownedProjects = async (ctx: QueryCtx) => {
  const identity = await verifyAuth(ctx);
  return ctx.db
    .query("projects")
    .withIndex("by_owner", (q) => q.eq("ownerId", identity.subject))
    .order("desc")
    .filter((q) => q.eq(q.field("deletedAt"), undefined));
};

export const create = mutation({
  args: { name: v.string() },
  handler: async (ctx, args) => {
    const identity = await verifyAuth(ctx);
    return await ctx.db.insert("projects", {
      name: projectName(args.name),
      ownerId: identity.subject,
      updatedAt: Date.now(),
    });
  },
});

/**
 * Creates a project from a starter template: its files, its install/dev
 * commands for the preview, and `template` so the dashboard can show it.
 */
export const createFromTemplate = mutation({
  args: { templateId: v.string(), name: v.string() },
  handler: async (ctx, args) => {
    const identity = await verifyAuth(ctx);
    if (!isTemplateId(args.templateId)) {
      throw new ConvexError("Unknown template");
    }
    const starter = STARTERS[args.templateId];

    const now = Date.now();
    const projectId = await ctx.db.insert("projects", {
      name: projectName(args.name),
      ownerId: identity.subject,
      updatedAt: now,
      template: args.templateId,
      settings: {
        installCommand: starter.installCommand ?? undefined,
        devCommand: starter.devCommand,
      },
    });

    for (const file of starter.files) {
      const { parentPath, name } = splitPath(file.path);
      await ctx.db.insert("files", {
        projectId,
        parentId: await ensureFolder(ctx, projectId, parentPath),
        name,
        type: "file",
        content: file.content,
        updatedAt: now,
      });
    }
    return projectId;
  },
});

export const getPartial = query({
  args: { limit: v.number() },
  handler: async (ctx, args) => (await ownedProjects(ctx)).take(args.limit),
});

export const get = query({
  args: {},
  handler: async (ctx) => (await ownedProjects(ctx)).collect(),
});

export const getById = query({
  args: { id: v.id("projects") },
  handler: async (ctx, args) => {
    const { project } = await verifyProjectAccess(ctx, args.id);
    return project;
  },
});

export const rename = mutation({
  args: { id: v.id("projects"), name: v.string() },
  handler: async (ctx, args) => {
    await verifyProjectAccess(ctx, args.id);
    await ctx.db.patch(args.id, {
      name: projectName(args.name),
      updatedAt: Date.now(),
    });
  },
});

/** Commands the preview runs in the WebContainer. Empty strings reset to defaults. */
export const updateSettings = mutation({
  args: {
    id: v.id("projects"),
    settings: v.object({
      installCommand: v.optional(v.string()),
      devCommand: v.optional(v.string()),
    }),
  },
  handler: async (ctx, args) => {
    await verifyProjectAccess(ctx, args.id);
    await ctx.db.patch(args.id, {
      settings: {
        installCommand: args.settings.installCommand?.trim() || undefined,
        devCommand: args.settings.devCommand?.trim() || undefined,
      },
      updatedAt: Date.now(),
    });
  },
});

/** Moves a project to Recently deleted, where it waits 30 days. */
export const remove = mutation({
  args: { id: v.id("projects") },
  handler: async (ctx, args) => {
    await verifyProjectAccess(ctx, args.id);
    await cancelProcessing(ctx, await getProcessingInProject(ctx, args.id));
    await ctx.db.patch(args.id, { deletedAt: Date.now() });
    await syncThreadLists(ctx, args.id);
  },
});

const CONTENT_BATCH = 200;

/** Deletes one batch of a removed project's contents, rescheduling until none are left. */
export const removeContents = internalMutation({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }): Promise<void> => {
    const deleteAll = async (docs: { _id: Id<TableNames> }[]) => {
      await Promise.all(docs.map((doc) => ctx.db.delete(doc._id)));
      return docs.length < CONTENT_BATCH;
    };

    // Each step runs only once the previous table is empty, so one batch
    // never mixes tables and the work splits evenly across reschedules.
    const steps = [
      () => deleteProjectFilesBatch(ctx, projectId),
      async () =>
        deleteAll(
          await ctx.db
            .query("fileVersions")
            .withIndex("by_project", (q) => q.eq("projectId", projectId))
            .take(CONTENT_BATCH),
        ),
      // Thread branches: their layer rows, then the branches themselves.
      async () =>
        deleteAll(
          await ctx.db
            .query("branchFiles")
            .withIndex("by_project", (q) => q.eq("projectId", projectId))
            .take(CONTENT_BATCH),
        ),
      async () =>
        deleteAll(
          await ctx.db
            .query("branchUndo")
            .withIndex("by_project", (q) => q.eq("projectId", projectId))
            .take(CONTENT_BATCH),
        ),
      async () =>
        deleteAll(
          await ctx.db
            .query("branches")
            .withIndex("by_project", (q) => q.eq("projectId", projectId))
            .take(CONTENT_BATCH),
        ),
      async () =>
        deleteAll(
          await ctx.db
            .query("checkpoints")
            .withIndex("by_project", (q) => q.eq("projectId", projectId))
            .take(CONTENT_BATCH),
        ),
      async () =>
        deleteAll(
          await ctx.db
            .query("commands")
            .withIndex("by_project_status", (q) => q.eq("projectId", projectId))
            .take(CONTENT_BATCH),
        ),
      async () =>
        deleteAll(
          await ctx.db
            .query("schedules")
            .withIndex("by_project", (q) => q.eq("projectId", projectId))
            .take(CONTENT_BATCH),
        ),
      async () =>
        deleteAll(
          await ctx.db
            .query("commandRunners")
            .withIndex("by_project", (q) => q.eq("projectId", projectId))
            .take(CONTENT_BATCH),
        ),
      async () =>
        deleteAll(
          await ctx.db
            .query("gitBaseline")
            .withIndex("by_project", (q) => q.eq("projectId", projectId))
            .take(CONTENT_BATCH),
        ),
      async () =>
        deleteAll(
          await ctx.db
            .query("projectEnv")
            .withIndex("by_project", (q) => q.eq("projectId", projectId))
            .take(CONTENT_BATCH),
        ),
      async () =>
        deleteAll(
          await ctx.db
            .query("deployments")
            .withIndex("by_project_created", (q) =>
              q.eq("projectId", projectId),
            )
            .take(CONTENT_BATCH),
        ),
      // Message images: every blob the owner uploaded in this project, sent
      // or not. Blobs without an upload record aren't provably theirs.
      async () => {
        const uploads = await ctx.db
          .query("uploads")
          .withIndex("by_project", (q) => q.eq("projectId", projectId))
          .take(CONTENT_BATCH);
        await Promise.all(
          uploads.map((upload) => ctx.storage.delete(upload.storageId)),
        );
        return deleteAll(uploads);
      },
      async () =>
        deleteAll(
          await ctx.db
            .query("messages")
            .withIndex("by_project_status", (q) => q.eq("projectId", projectId))
            .take(CONTENT_BATCH),
        ),
      async () =>
        deleteAll(
          await ctx.db
            .query("conversations")
            .withIndex("by_project", (q) => q.eq("projectId", projectId))
            .take(CONTENT_BATCH),
        ),
    ];

    for (const step of steps) {
      if (!(await step())) {
        await ctx.scheduler.runAfter(0, internal.projects.removeContents, {
          projectId,
        });
        return;
      }
    }
  },
});
