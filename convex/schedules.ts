/**
 * Scheduled tasks: at set times the agent works on a prompt by itself, in a
 * thread on its own branch. A background job (`schedules/server`) claims the
 * ones that are due and starts them.
 */
import { ConvexError, v } from "convex/values";

import { parseModelRef } from "../src/lib/ai/model-ref";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx } from "./_generated/server";
import {
  getLiveProject,
  getLiveThread,
  validateInternalKey,
  verifyProjectAccess,
} from "./lib/guards";
import {
  isTimeZone,
  MAX_SCHEDULE_NAME,
  MAX_SCHEDULE_PROMPT,
  MAX_SCHEDULES,
  nextRunAfter,
} from "./lib/schedules";
import { cutText } from "./lib/text";
import { scheduleEvery } from "./schema";

const internalKey = v.string();

/** Schedules started per check; the rest wait for the next one. */
const MAX_DUE = 50;

export const list = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    await verifyProjectAccess(ctx, projectId);
    const schedules = await ctx.db
      .query("schedules")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .take(MAX_SCHEDULES);
    return await Promise.all(
      schedules.map(async (schedule) => {
        const thread = schedule.lastThreadId
          ? await getLiveThread(ctx, schedule.lastThreadId)
          : null;
        return {
          _id: schedule._id,
          name: schedule.name,
          prompt: schedule.prompt,
          modelRef: schedule.modelRef ?? null,
          every: schedule.every,
          weekday: schedule.weekday,
          minute: schedule.minute,
          timeZone: schedule.timeZone,
          openPr: schedule.openPr,
          nextRunAt: schedule.nextRunAt ?? null,
          lastRunAt: schedule.lastRunAt ?? null,
          lastError: schedule.lastError ?? null,
          lastThread: thread && {
            _id: thread._id,
            status: thread.status ?? null,
          },
        };
      }),
    );
  },
});

/** Projects of one person whose schedules are looked at. */
const WATCHED_PROJECTS = 100;

/**
 * The caller's schedules whose last run didn't start, or didn't open its pull
 * request: nothing else says so while they are away.
 */
export const failed = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];
    const projects = await ctx.db
      .query("projects")
      .withIndex("by_owner_deleted", (q) =>
        q.eq("ownerId", identity.subject).eq("deletedAt", undefined),
      )
      .take(WATCHED_PROJECTS);
    const failures = await Promise.all(
      projects.map(async (project) =>
        (
          await ctx.db
            .query("schedules")
            .withIndex("by_project", (q) => q.eq("projectId", project._id))
            .take(MAX_SCHEDULES)
        ).flatMap(({ _id, name, lastError, lastRunAt }) =>
          lastError && lastRunAt
            ? [
                {
                  _id,
                  projectId: project._id,
                  projectName: project.name,
                  name,
                  error: lastError,
                  at: lastRunAt,
                },
              ]
            : [],
        ),
      ),
    );
    return failures.flat().sort((a, b) => b.at - a.at);
  },
});

const getOwnSchedule = async (ctx: MutationCtx, id: Id<"schedules">) => {
  const schedule = await ctx.db.get(id);
  if (!schedule) throw new ConvexError("That schedule is gone");
  await verifyProjectAccess(ctx, schedule.projectId);
  return schedule;
};

/** Adds a schedule, or changes the one with `id`. A paused one stays paused. */
export const save = mutation({
  args: {
    projectId: v.id("projects"),
    id: v.optional(v.id("schedules")),
    name: v.string(),
    prompt: v.string(),
    modelRef: v.optional(v.string()),
    every: scheduleEvery,
    weekday: v.number(),
    minute: v.number(),
    timeZone: v.string(),
    openPr: v.boolean(),
  },
  handler: async (ctx, { projectId, id, ...args }) => {
    const { project } = await verifyProjectAccess(ctx, projectId);
    const name = cutText(args.name.trim(), 0, MAX_SCHEDULE_NAME);
    const prompt = args.prompt.trim();
    if (!name) throw new ConvexError("Give the schedule a name");
    if (!prompt) throw new ConvexError("Say what the agent should do");
    if (prompt.length > MAX_SCHEDULE_PROMPT) {
      throw new ConvexError("That task is too long");
    }
    if (args.modelRef !== undefined && !parseModelRef(args.modelRef)) {
      throw new ConvexError("Invalid model");
    }
    const within = (value: number, max: number) =>
      Number.isInteger(value) && value >= 0 && value <= max;
    if (
      !within(args.weekday, 6) ||
      !within(args.minute, 24 * 60 - 1) ||
      !isTimeZone(args.timeZone)
    ) {
      throw new ConvexError("Invalid time");
    }
    const fields = {
      ...args,
      modelRef: args.modelRef,
      name,
      prompt,
      openPr: args.openPr && project.git !== undefined,
    };
    const nextRunAt = nextRunAfter(args, Date.now());

    if (id) {
      const schedule = await getOwnSchedule(ctx, id);
      if (schedule.projectId !== projectId) {
        throw new ConvexError("That schedule is gone");
      }
      await ctx.db.patch(id, {
        ...fields,
        ...(schedule.nextRunAt !== undefined && { nextRunAt }),
      });
      return id;
    }
    const existing = await ctx.db
      .query("schedules")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .take(MAX_SCHEDULES);
    if (existing.length === MAX_SCHEDULES) {
      throw new ConvexError(
        `A project can have up to ${MAX_SCHEDULES} schedules`,
      );
    }
    return await ctx.db.insert("schedules", {
      projectId,
      ...fields,
      nextRunAt,
    });
  },
});

export const setPaused = mutation({
  args: { id: v.id("schedules"), paused: v.boolean() },
  handler: async (ctx, { id, paused }) => {
    const schedule = await getOwnSchedule(ctx, id);
    await ctx.db.patch(id, {
      nextRunAt: paused ? undefined : nextRunAfter(schedule, Date.now()),
    });
  },
});

export const remove = mutation({
  args: { id: v.id("schedules") },
  handler: async (ctx, { id }) => {
    await getOwnSchedule(ctx, id);
    await ctx.db.delete(id);
  },
});

/**
 * Takes the schedules that are due and moves each to its next time. Runs
 * missed while the server was down are made up for once, not one by one.
 */
export const claimDue = mutation({
  args: { internalKey },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const now = Date.now();
    const due = await ctx.db
      .query("schedules")
      .withIndex("by_next_run", (q) =>
        q.gt("nextRunAt", 0).lte("nextRunAt", now),
      )
      .take(MAX_DUE);
    const claimed: Id<"schedules">[] = [];
    for (const schedule of due) {
      await ctx.db.patch(schedule._id, {
        nextRunAt: nextRunAfter(schedule, now),
      });
      // Skipped, not removed: the project can still be restored.
      if (await getLiveProject(ctx, schedule.projectId)) {
        claimed.push(schedule._id);
      }
    }
    return claimed;
  },
});

export const getForServer = query({
  args: { internalKey, id: v.id("schedules") },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const schedule = await ctx.db.get(args.id);
    const project = schedule && (await getLiveProject(ctx, schedule.projectId));
    return project ? { schedule, ownerId: project.ownerId } : null;
  },
});

const isRunning = async (ctx: MutationCtx, schedule: Doc<"schedules">) => {
  if (!schedule.lastThreadId) return false;
  const thread = await getLiveThread(ctx, schedule.lastThreadId);
  return thread?.status === "processing";
};

/**
 * Creates the thread of a run. Null when there is nothing to start: the
 * schedule is gone, or its last run is still going. The same `runKey` gets
 * the same thread.
 */
export const startThread = mutation({
  args: { internalKey, id: v.id("schedules"), runKey: v.string() },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const schedule = await ctx.db.get(args.id);
    const project = schedule && (await getLiveProject(ctx, schedule.projectId));
    if (!project) return null;
    if (schedule.lastRunKey === args.runKey && schedule.lastThreadId) {
      return schedule.lastThreadId;
    }
    if (await isRunning(ctx, schedule)) return null;

    const now = Date.now();
    const threadId = await ctx.db.insert("conversations", {
      projectId: schedule.projectId,
      ownerId: project.ownerId,
      title: schedule.name,
      updatedAt: now,
      onBranch: true,
      scheduleId: schedule._id,
      ...(schedule.modelRef && { modelRef: schedule.modelRef }),
    });
    await ctx.db.patch(schedule._id, {
      lastRunAt: now,
      lastThreadId: threadId,
      lastRunKey: args.runKey,
      lastError: undefined,
    });
    return threadId;
  },
});

/** Keeps why a run didn't start or finish, for the schedule's row. */
export const recordError = mutation({
  args: { internalKey, id: v.id("schedules"), error: v.string() },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    if (await ctx.db.get(args.id)) {
      await ctx.db.patch(args.id, {
        lastError: cutText(args.error, 0, 500),
        lastRunAt: Date.now(),
      });
    }
  },
});
