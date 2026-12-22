/**
 * Settings → Usage: tokens and estimated cost over a date range, the most
 * expensive runs, and the optional monthly budget. Everything reads the
 * rollups `convex/lib/usage.ts` keeps as runs finish.
 */
import { ConvexError, v } from "convex/values";

import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalMutation, mutation, query } from "./_generated/server";
import { getProjectRole, validateInternalKey, verifyAuth } from "./lib/guards";
import {
  aggregateDaily,
  reachedBudget,
  recordRunUsage,
  spentSince,
} from "./lib/usage";
import { findSettings, getOrCreateSettings } from "./lib/userSettings";

/** More rollup rows than this (years of heavy use) are left out and flagged. */
const MAX_DAILY_ROWS = 8_000;
const TOP_RUNS = 8;
/** Runs looked at to find the top ones in range; older expensive runs are skipped. */
const MAX_TOP_SCAN = 2_000;
const MAX_BUDGET_USD = 1_000_000;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const assertDay = (day: string | undefined) => {
  if (day !== undefined && !DAY.test(day)) {
    throw new ConvexError("Days look like YYYY-MM-DD");
  }
};

/**
 * Usage since `fromDay` (UTC, inclusive; omitted = all time). The client
 * passes the day so the query stays cached and deterministic.
 */
export const summary = query({
  args: { fromDay: v.optional(v.string()) },
  handler: async (ctx, { fromDay }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    assertDay(fromDay);
    const ownerId = identity.subject;

    const rows = await ctx.db
      .query("usageDaily")
      .withIndex("by_owner_day", (q) =>
        fromDay
          ? q.eq("ownerId", ownerId).gte("day", fromDay)
          : q.eq("ownerId", ownerId),
      )
      .take(MAX_DAILY_ROWS + 1);
    const truncated = rows.length > MAX_DAILY_ROWS;
    const aggregate = aggregateDaily(rows.slice(0, MAX_DAILY_ROWS));

    const projectNames = new Map<Id<"projects">, string | null>();
    const projectName = async (projectId: Id<"projects">) => {
      if (!projectNames.has(projectId)) {
        const project = await ctx.db.get("projects", projectId);
        projectNames.set(
          projectId,
          project && (await getProjectRole(ctx, project, ownerId))
            ? project.name
            : null,
        );
      }
      return projectNames.get(projectId) ?? null;
    };

    const projects = await Promise.all(
      aggregate.projects.map(async (row) => ({
        ...row,
        name: await projectName(row.projectId),
      })),
    );

    // Most expensive first; only runs that cost something.
    const topRuns = [];
    let scanned = 0;
    for await (const run of ctx.db
      .query("usageRuns")
      .withIndex("by_owner_cost", (q) =>
        q.eq("ownerId", ownerId).gt("costUsd", 0),
      )
      .order("desc")) {
      if (++scanned > MAX_TOP_SCAN || topRuns.length >= TOP_RUNS) break;
      if (fromDay && run.day < fromDay) continue;
      const conversation = await ctx.db.get(
        "conversations",
        run.conversationId,
      );
      topRuns.push({
        _id: run._id,
        at: run.at,
        modelId: run.modelId,
        inputTokens: run.inputTokens,
        outputTokens: run.outputTokens,
        costUsd: run.costUsd ?? 0,
        projectId: run.projectId,
        projectName: await projectName(run.projectId),
        conversationId: conversation ? run.conversationId : null,
        messageId: run.messageId,
        title: conversation?.title ?? null,
      });
    }

    return { ...aggregate, projects, topRuns, truncated };
  },
});

/** Spend since `monthStart` (UTC "YYYY-MM-01") against the monthly budget. */
export const budget = query({
  args: { monthStart: v.string() },
  handler: async (ctx, { monthStart }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    assertDay(monthStart);
    const ownerId = identity.subject;

    const settings = await findSettings(ctx, ownerId);
    const budgetUsd = settings?.monthlyBudgetUsd ?? null;
    const stopAtBudget = settings?.stopAtBudget === true;
    if (budgetUsd === null) return { budgetUsd, spentUsd: 0, stopAtBudget };
    const spentUsd = await spentSince(ctx, ownerId, monthStart);
    return { budgetUsd, spentUsd, stopAtBudget };
  },
});

/** The budget a run must stop for right now, or null (see `reachedBudget`). */
export const reachedForServer = query({
  args: { internalKey: v.string(), ownerId: v.string() },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    return await reachedBudget(ctx, args.ownerId, Date.now());
  },
});

/** Whether runs stop once the budget is used up, instead of only warning. */
export const setStopAtBudget = mutation({
  args: { stop: v.boolean() },
  handler: async (ctx, { stop }) => {
    const identity = await verifyAuth(ctx);
    const settings = await getOrCreateSettings(ctx, identity.subject);
    await ctx.db.patch("userSettings", settings._id, {
      stopAtBudget: stop || undefined,
      updatedAt: Date.now(),
    });
  },
});

/** Sets or clears (null) the monthly budget. */
export const setMonthlyBudget = mutation({
  args: { budgetUsd: v.union(v.number(), v.null()) },
  handler: async (ctx, { budgetUsd }) => {
    const identity = await verifyAuth(ctx);
    if (
      budgetUsd !== null &&
      (!Number.isFinite(budgetUsd) ||
        budgetUsd <= 0 ||
        budgetUsd > MAX_BUDGET_USD)
    ) {
      throw new ConvexError(
        `The budget must be between $0 and $${MAX_BUDGET_USD.toLocaleString("en")}.`,
      );
    }
    const value =
      budgetUsd === null ? undefined : Math.round(budgetUsd * 100) / 100;
    const settings = await getOrCreateSettings(ctx, identity.subject);
    await ctx.db.patch("userSettings", settings._id, {
      monthlyBudgetUsd: value,
      updatedAt: Date.now(),
    });
  },
});

const BACKFILL_BATCH = 200;

/**
 * One-off: adds runs finished before the rollups existed. Walks every
 * message in batches and skips the ones already counted, so running it again
 * is harmless. `npx convex run usage:backfill`
 */
export const backfill = internalMutation({
  args: { cursor: v.optional(v.union(v.string(), v.null())) },
  handler: async (ctx, { cursor }) => {
    const page = await ctx.db
      .query("messages")
      .paginate({ cursor: cursor ?? null, numItems: BACKFILL_BATCH });

    const owners = new Map<Id<"projects">, string | null>();
    let added = 0;
    for (const message of page.page) {
      if (message.role !== "assistant" || !message.usage) continue;
      // A running reply is counted when it settles.
      if (message.status === "processing") continue;
      const counted = await ctx.db
        .query("usageRuns")
        .withIndex("by_message", (q) => q.eq("messageId", message._id))
        .first();
      if (counted) continue;
      if (!message.userId && !owners.has(message.projectId)) {
        const project = await ctx.db.get("projects", message.projectId);
        owners.set(message.projectId, project?.ownerId ?? null);
      }
      const ownerId = message.userId ?? owners.get(message.projectId);
      if (!ownerId) continue;
      await recordRunUsage(ctx, {
        ownerId,
        at: message.completedAt ?? message._creationTime,
        projectId: message.projectId,
        conversationId: message.conversationId,
        messageId: message._id,
        modelId: message.modelId,
        ...message.usage,
      });
      added++;
    }

    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.usage.backfill, {
        cursor: page.continueCursor,
      });
    }
    return { added, done: page.isDone };
  },
});
