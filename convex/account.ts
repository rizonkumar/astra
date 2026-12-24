/**
 * Deleting an account's data. What someone made in projects of other people
 * stays there, as it does when they leave one: without their name, only the
 * id their account had.
 */
import { v } from "convex/values";

import { internal } from "./_generated/api";
import type { Id, TableNames } from "./_generated/dataModel";
import {
  internalMutation,
  mutation,
  type MutationCtx,
} from "./_generated/server";
import { takeBatch } from "./lib/batches";
import { validateInternalKey } from "./lib/guards";
import { forgetRates } from "./lib/rateLimits";
import { cancelProcessing, getProcessingInProject } from "./lib/stopRuns";
import { removeMember } from "./members";
import { emptyFor, removeProject } from "./trash";

/** Projects removed, and projects of others left, per step. */
const PROJECT_BATCH = 20;
const ROW_BATCH = 500;
/** How long a session that was open can still write after its account is gone. */
const LAST_WRITES_MS = 10 * 60_000;

const deleteRows = async (
  ctx: MutationCtx,
  rows: AsyncIterable<{ _id: Id<TableNames> }>,
) => {
  const { batch, done } = await takeBatch(rows, ROW_BATCH);
  for (const { _id } of batch) await ctx.db.delete(_id);
  return done;
};

/** Keys and tokens, all in the first step: they are the first to be gone. */
const deleteSecrets = async (ctx: MutationCtx, userId: string) => {
  const tables = [
    ctx.db
      .query("userSettings")
      .withIndex("by_owner", (q) => q.eq("ownerId", userId)),
    ctx.db
      .query("mcpServers")
      .withIndex("by_owner", (q) => q.eq("ownerId", userId)),
    ctx.db
      .query("deployTokens")
      .withIndex("by_owner_target", (q) => q.eq("ownerId", userId)),
    ctx.db
      .query("pushSubscriptions")
      .withIndex("by_owner", (q) => q.eq("ownerId", userId)),
    ctx.db
      .query("chatWebhooks")
      .withIndex("by_owner", (q) => q.eq("ownerId", userId)),
    ctx.db
      .query("chatNotices")
      .withIndex("by_owner", (q) => q.eq("ownerId", userId)),
  ];
  for (const rows of tables) await deleteRows(ctx, rows);
};

const stopRuns = async (ctx: MutationCtx, userId: string) => {
  const running = await ctx.db
    .query("messages")
    .withIndex("by_user_status", (q) =>
      q.eq("userId", userId).eq("status", "processing"),
    )
    .collect();
  await cancelProcessing(ctx, running);
};

/** One step of it; the rest goes on in the background. */
const erase = async (ctx: MutationCtx, userId: string): Promise<void> => {
  await deleteSecrets(ctx, userId);
  await stopRuns(ctx, userId);

  const projects = await ctx.db
    .query("projects")
    .withIndex("by_owner", (q) => q.eq("ownerId", userId))
    .take(PROJECT_BATCH);
  for (const { _id } of projects) {
    await cancelProcessing(ctx, await getProcessingInProject(ctx, _id));
    await removeProject(ctx, _id);
  }
  const memberships = await ctx.db
    .query("projectMembers")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .take(PROJECT_BATCH);
  for (const member of memberships) await removeMember(ctx, member);

  const more = () =>
    ctx.scheduler.runAfter(0, internal.account.eraseMore, { userId });
  if (
    projects.length === PROJECT_BATCH ||
    memberships.length === PROJECT_BATCH
  ) {
    return void (await more());
  }

  // Threads they deleted in projects of others.
  await emptyFor(ctx, userId);
  // After the runs, which add their usage as they stop.
  const rest = [
    () =>
      ctx.db
        .query("userSkills")
        .withIndex("by_owner_name", (q) => q.eq("ownerId", userId)),
    () =>
      ctx.db
        .query("usageDaily")
        .withIndex("by_owner_day", (q) => q.eq("ownerId", userId)),
    () =>
      ctx.db
        .query("usageRuns")
        .withIndex("by_owner_cost", (q) => q.eq("ownerId", userId)),
    () =>
      ctx.db
        .query("milestones")
        .withIndex("by_user", (q) => q.eq("userId", userId)),
    () =>
      ctx.db
        .query("projectPins")
        .withIndex("by_user", (q) => q.eq("userId", userId)),
    () =>
      ctx.db
        .query("feedback")
        .withIndex("by_user", (q) => q.eq("userId", userId)),
  ];
  for (const rows of rest) {
    if (!(await deleteRows(ctx, rows()))) return void (await more());
  }
  await forgetRates(ctx, userId);
};

export const eraseMore = internalMutation({
  args: { userId: v.string() },
  handler: (ctx, { userId }) => erase(ctx, userId),
});

/** Deletes everything someone has, from the route that deletes the account. */
export const eraseForServer = mutation({
  args: { internalKey: v.string(), userId: v.string() },
  handler: async (ctx, { internalKey, userId }) => {
    validateInternalKey(internalKey);
    await erase(ctx, userId);
  },
});

/**
 * Once the account itself is gone, looks again in a few minutes: a tab that
 * was open may have saved something in the meantime.
 */
export const eraseLeftoversForServer = mutation({
  args: { internalKey: v.string(), userId: v.string() },
  handler: async (ctx, { internalKey, userId }) => {
    validateInternalKey(internalKey);
    await ctx.scheduler.runAfter(LAST_WRITES_MS, internal.account.eraseMore, {
      userId,
    });
  },
});
