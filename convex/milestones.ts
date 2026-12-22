/**
 * How far new people get: signed up, added a key, made a project, got a
 * reply. Times only, nothing about what they made; gone with the account.
 */
import { v } from "convex/values";

import { internalQuery, mutation, query } from "./_generated/server";
import { verifyAuth } from "./lib/guards";
import { findMilestones } from "./lib/milestones";
import { findSettings } from "./lib/userSettings";

const DAY_MS = 24 * 60 * 60_000;
/** People read for one report. */
const MAX_PEOPLE = 10_000;

/** Whether the app still has to say that this person arrived. */
export const hasArrived = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    return (await findMilestones(ctx, identity.subject)) !== null;
  },
});

/** The first time someone opens the app. Counts what they already have. */
export const arrive = mutation({
  args: {},
  handler: async (ctx) => {
    const { subject: userId } = await verifyAuth(ctx);
    if (await findMilestones(ctx, userId)) return;

    const settings = await findSettings(ctx, userId);
    const project = await ctx.db
      .query("projects")
      .withIndex("by_owner", (q) => q.eq("ownerId", userId))
      .first();
    const run = await ctx.db
      .query("usageRuns")
      .withIndex("by_owner_cost", (q) => q.eq("ownerId", userId))
      .first();
    const now = Date.now();
    await ctx.db.insert("milestones", {
      userId,
      // Someone who was here before this was counted joined back then.
      joinedAt: Math.min(
        now,
        ...[settings, project, run].flatMap((row) =>
          row ? [row._creationTime] : [],
        ),
      ),
      keyAt: settings?.providerKeys[0]?.updatedAt,
      projectAt: project?._creationTime,
      replyAt: run?.at,
    });
  },
});

/**
 * Of the people who joined in the last `days`, how many got to each step:
 * `npx convex run milestones:report '{"days":30}'`.
 */
export const report = internalQuery({
  args: { days: v.number() },
  handler: async (ctx, { days }) => {
    const people = await ctx.db
      .query("milestones")
      .withIndex("by_joined", (q) =>
        q.gte("joinedAt", Date.now() - days * DAY_MS),
      )
      .order("desc")
      .take(MAX_PEOPLE);
    const count = (step: "keyAt" | "projectAt" | "replyAt") =>
      people.filter((person) => person[step] !== undefined).length;
    return {
      joined: people.length,
      addedKey: count("keyAt"),
      madeProject: count("projectAt"),
      gotReply: count("replyAt"),
    };
  },
});
