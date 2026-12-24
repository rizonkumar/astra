import { ConvexError, v } from "convex/values";

import { internal } from "./_generated/api";
import type { Doc, Id, TableNames } from "./_generated/dataModel";
import {
  internalMutation,
  mutation,
  query,
  type QueryCtx,
} from "./_generated/server";
import { isTemplateId } from "../src/features/templates/catalog";
import { STARTERS } from "../src/features/templates/registry";
import { assertProjectRoom } from "./lib/accountLimits";
import { takeBatch } from "./lib/batches";
import { deleteProjectFilesBatch, deleteTrashedFilesBatch } from "./lib/files";
import {
  findProjectAccess,
  getLiveProject,
  verifyAuth,
  verifyProjectAccess,
  type ProjectRole,
} from "./lib/guards";
import { ensureFolder, splitPath } from "./lib/paths";
import { cancelProcessing, getProcessingInProject } from "./lib/stopRuns";
import { syncThreadLists } from "./lib/threads";
import { reachMilestone } from "./lib/milestones";

const projectName = (name: string) => {
  const trimmed = name.trim();
  if (!trimmed) {
    throw new ConvexError("Project name cannot be empty");
  }
  return trimmed;
};

/** A project as someone in it sees it, with what they are in it. */
export type ProjectView = Doc<"projects"> & { role: ProjectRole };

const viewAs = (project: Doc<"projects">, role: ProjectRole): ProjectView => ({
  ...project,
  // The public link is the owner's to give out.
  ...(role !== "owner" && { shareToken: undefined }),
  role,
});

const ownedProjects = (ctx: QueryCtx, userId: string) =>
  ctx.db
    .query("projects")
    .withIndex("by_owner", (q) => q.eq("ownerId", userId))
    .order("desc")
    .filter((q) => q.eq(q.field("deletedAt"), undefined));

/** Projects of others that someone was invited to; more than this is rare. */
const MAX_SHARED = 100;

const sharedProjects = async (ctx: QueryCtx, userId: string) => {
  const memberships = await ctx.db
    .query("projectMembers")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .order("desc")
    .take(MAX_SHARED);
  const projects = await Promise.all(
    memberships.map(async ({ projectId, role }) => {
      const project = await getLiveProject(ctx, projectId);
      return project && viewAs(project, role);
    }),
  );
  return projects.filter((project) => project !== null);
};

/** The projects someone may open, newest first: their own and shared ones. */
export const listProjects = async (ctx: QueryCtx, limit?: number) => {
  const { subject } = await verifyAuth(ctx);
  const owned = ownedProjects(ctx, subject);
  const [own, shared] = await Promise.all([
    limit === undefined ? owned.collect() : owned.take(limit),
    sharedProjects(ctx, subject),
  ]);
  return [...own.map((project) => viewAs(project, "owner")), ...shared]
    .sort((a, b) => b._creationTime - a._creationTime)
    .slice(0, limit);
};

export const create = mutation({
  args: { name: v.string() },
  handler: async (ctx, args) => {
    const identity = await verifyAuth(ctx);
    await assertProjectRoom(ctx, identity.subject);
    await reachMilestone(ctx, identity.subject, "projectAt");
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
    await assertProjectRoom(ctx, identity.subject);
    await reachMilestone(ctx, identity.subject, "projectAt");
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
  handler: (ctx, args) => listProjects(ctx, args.limit),
});

export const get = query({
  args: {},
  handler: (ctx) => listProjects(ctx),
});

/** Null once it is deleted or the visitor is taken out of it, so an open page can close. */
/** `id` comes from the address bar: one that can't be an id is no project. */
export const getById = query({
  args: { id: v.string() },
  handler: async (ctx, args) => {
    const id = ctx.db.normalizeId("projects", args.id);
    const access = id && (await findProjectAccess(ctx, id, "view"));
    return access && viewAs(access.project, access.role);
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
    const deleteAll = async (rows: AsyncIterable<{ _id: Id<TableNames> }>) => {
      const { batch, done } = await takeBatch(rows, CONTENT_BATCH);
      await Promise.all(batch.map((doc) => ctx.db.delete(doc._id)));
      return done;
    };

    // Each step runs only once the previous table is empty, so one batch
    // never mixes tables and the work splits evenly across reschedules.
    const steps = [
      () => deleteProjectFilesBatch(ctx, projectId),
      () => deleteTrashedFilesBatch(ctx, projectId),
      () =>
        deleteAll(
          ctx.db
            .query("fileTrash")
            .withIndex("by_project", (q) => q.eq("projectId", projectId)),
        ),
      () =>
        deleteAll(
          ctx.db
            .query("revertSteps")
            .withIndex("by_project", (q) => q.eq("projectId", projectId)),
        ),
      () =>
        deleteAll(
          ctx.db
            .query("reverts")
            .withIndex("by_project", (q) => q.eq("projectId", projectId)),
        ),
      () =>
        deleteAll(
          ctx.db
            .query("fileVersions")
            .withIndex("by_project", (q) => q.eq("projectId", projectId)),
        ),
      // Thread branches: their layer rows, then the branches themselves.
      () =>
        deleteAll(
          ctx.db
            .query("branchFiles")
            .withIndex("by_project", (q) => q.eq("projectId", projectId)),
        ),
      () =>
        deleteAll(
          ctx.db
            .query("branchUndo")
            .withIndex("by_project", (q) => q.eq("projectId", projectId)),
        ),
      () =>
        deleteAll(
          ctx.db
            .query("branches")
            .withIndex("by_project", (q) => q.eq("projectId", projectId)),
        ),
      () =>
        deleteAll(
          ctx.db
            .query("checkpoints")
            .withIndex("by_project", (q) => q.eq("projectId", projectId)),
        ),
      () =>
        deleteAll(
          ctx.db
            .query("commands")
            .withIndex("by_project_status", (q) =>
              q.eq("projectId", projectId),
            ),
        ),
      () =>
        deleteAll(
          ctx.db
            .query("pullComments")
            .withIndex("by_project", (q) => q.eq("projectId", projectId)),
        ),
      // The index first, so work on it that is still going stops.
      ...(
        [
          "codeIndexes",
          "codeFiles",
          "codeVectors",
          "threadShares",
          "sharedTurns",
          "sharedDiffs",
          // Its file goes with the uploads below.
          "projectPictures",
        ] as const
      ).map(
        (table) => () =>
          deleteAll(
            ctx.db
              .query(table)
              .withIndex("by_project", (q) => q.eq("projectId", projectId)),
          ),
      ),
      () =>
        deleteAll(
          ctx.db
            .query("projectMembers")
            .withIndex("by_project_user", (q) => q.eq("projectId", projectId)),
        ),
      () =>
        deleteAll(
          ctx.db
            .query("projectPins")
            .withIndex("by_project_user", (q) => q.eq("projectId", projectId)),
        ),
      () =>
        deleteAll(
          ctx.db
            .query("projectPresence")
            .withIndex("by_project_user", (q) => q.eq("projectId", projectId)),
        ),
      () =>
        deleteAll(
          ctx.db
            .query("projectCursors")
            .withIndex("by_project_user", (q) => q.eq("projectId", projectId)),
        ),
      () =>
        deleteAll(
          ctx.db
            .query("projectInvites")
            .withIndex("by_project", (q) => q.eq("projectId", projectId)),
        ),
      () =>
        deleteAll(
          ctx.db
            .query("schedules")
            .withIndex("by_project", (q) => q.eq("projectId", projectId)),
        ),
      () =>
        deleteAll(
          ctx.db
            .query("commandRunners")
            .withIndex("by_project_user", (q) => q.eq("projectId", projectId)),
        ),
      () =>
        deleteAll(
          ctx.db
            .query("gitStaged")
            .withIndex("by_project", (q) => q.eq("projectId", projectId)),
        ),
      () =>
        deleteAll(
          ctx.db
            .query("gitHeld")
            .withIndex("by_project", (q) => q.eq("projectId", projectId)),
        ),
      () =>
        deleteAll(
          ctx.db
            .query("gitBaseline")
            .withIndex("by_project", (q) => q.eq("projectId", projectId)),
        ),
      () =>
        deleteAll(
          ctx.db
            .query("projectEnv")
            .withIndex("by_project", (q) => q.eq("projectId", projectId)),
        ),
      () =>
        deleteAll(
          ctx.db
            .query("projectDatabases")
            .withIndex("by_project", (q) => q.eq("projectId", projectId)),
        ),
      () =>
        deleteAll(
          ctx.db
            .query("deployments")
            .withIndex("by_project_created", (q) =>
              q.eq("projectId", projectId),
            ),
        ),
      // Message images: every blob the owner uploaded in this project, sent
      // or not. Blobs without an upload record aren't provably theirs.
      async () => {
        const uploads = await ctx.db
          .query("uploads")
          .withIndex("by_project", (q) => q.eq("projectId", projectId))
          .take(CONTENT_BATCH);
        for (const upload of uploads) {
          await ctx.storage.delete(upload.storageId);
          await ctx.db.delete(upload._id);
        }
        return uploads.length < CONTENT_BATCH;
      },
      () =>
        deleteAll(
          ctx.db
            .query("messages")
            .withIndex("by_project_status", (q) =>
              q.eq("projectId", projectId),
            ),
        ),
      // After the messages, so a run that still writes makes no new one.
      () =>
        deleteAll(
          ctx.db
            .query("liveReplies")
            .withIndex("by_project", (q) => q.eq("projectId", projectId)),
        ),
      () =>
        deleteAll(
          ctx.db
            .query("conversations")
            .withIndex("by_project", (q) => q.eq("projectId", projectId)),
        ),
      () =>
        deleteAll(
          ctx.db
            .query("queuedMessages")
            .withIndex("by_project", (q) => q.eq("projectId", projectId)),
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
