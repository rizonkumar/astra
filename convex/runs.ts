/**
 * Recovery for agent runs whose worker died (servers stopped mid-run, a crash,
 * a lost Inngest event). Such replies would stay "processing" forever, so a
 * cron marks every reply that went quiet as interrupted, which frees the
 * thread: the composer sends again and the reply can be retried.
 */
import { v } from "convex/values";

import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { internalMutation, type MutationCtx } from "./_generated/server";
import { sealRun } from "./lib/checkpoints";
import { COMMAND_TIMEOUT_MS } from "./lib/commands";
import { getLive, settleLive } from "./lib/liveReplies";
import { notifyThread } from "./lib/push";
import {
  ASK_USER_TIMEOUT_MS,
  INTERRUPTED_MESSAGE,
  STALE_RUN_MS,
} from "./lib/runs";
import { recordMessageUsage } from "./lib/usage";

/** Replies checked per sweep; the cron runs every minute. */
const SWEEP_LIMIT = 200;

/** The run's last sign of life. */
const lastActivity = async (ctx: MutationCtx, message: Doc<"messages">) =>
  Math.max(
    (await getLive(ctx, message._id))?.lastActivityAt ?? 0,
    message.lastActivityAt ?? 0,
    message.startedAt ?? 0,
    message._creationTime,
  );

/**
 * How long a run may stay quiet. Waiting on the user (askUser) or on a
 * command in the browser is quiet by design, so those get their own timeout
 * on top of the usual allowance.
 */
const allowedQuiet = async (ctx: MutationCtx, message: Doc<"messages">) => {
  const questions = message.questions;
  if (questions && questions.items.length > 0 && !questions.answers) {
    return ASK_USER_TIMEOUT_MS + STALE_RUN_MS;
  }
  const command = await ctx.db
    .query("commands")
    .withIndex("by_message", (q) => q.eq("messageId", message._id))
    .order("desc")
    .first();
  if (
    command &&
    (command.status === "queued" || command.status === "running")
  ) {
    return COMMAND_TIMEOUT_MS + STALE_RUN_MS;
  }
  return STALE_RUN_MS;
};

/** Marks one quiet reply interrupted, with its thread and any open command. */
const interrupt = async (ctx: MutationCtx, message: Doc<"messages">) => {
  const now = Date.now();
  await ctx.db.patch(message._id, {
    ...(await settleLive(ctx, message._id)),
    status: "failed",
    errorCode: "interrupted",
    error: INTERRUPTED_MESSAGE,
    completedAt: now,
  });
  await sealRun(ctx, message._id);
  await recordMessageUsage(ctx, message, now);
  const conversation = await ctx.db.get(message.conversationId);
  if (conversation?.status === "processing") {
    await ctx.db.patch(conversation._id, { status: "failed", updatedAt: now });
    await notifyThread(ctx, message, "failed");
  }
  const commands = await ctx.db
    .query("commands")
    .withIndex("by_message", (q) => q.eq("messageId", message._id))
    .collect();
  await Promise.all(
    commands
      .filter((c) => c.status === "queued" || c.status === "running")
      .map((c) => ctx.db.patch(c._id, { status: "timed_out", updatedAt: now })),
  );
};

/**
 * Commands still open long after their reply ended (a reply stopped before
 * command cleanup existed, or a browser that vanished mid-run) would spin
 * forever in the chat, so they time out too.
 */
const sweepOrphanedCommands = async (ctx: MutationCtx, now: number) => {
  const cutoff = now - (COMMAND_TIMEOUT_MS + STALE_RUN_MS);
  let orphaned = 0;
  for (const status of ["queued", "running"] as const) {
    const stale = await ctx.db
      .query("commands")
      .withIndex("by_status_updated", (q) =>
        q.eq("status", status).lt("updatedAt", cutoff),
      )
      .take(SWEEP_LIMIT);
    for (const command of stale) {
      const message = await ctx.db.get(command.messageId);
      if (message?.status === "processing") continue;
      await ctx.db.patch(command._id, { status: "timed_out", updatedAt: now });
      orphaned += 1;
    }
  }
  return orphaned;
};

/** Goes on where `sealRun` stopped, unless the reply is being retried. */
export const sealRest = internalMutation({
  args: { messageId: v.id("messages"), after: v.number() },
  handler: async (ctx, { messageId, after }) => {
    const message = await ctx.db.get(messageId);
    if (!message || message.status === "processing") return;
    await sealRun(ctx, messageId, after);
  },
});

const isStale = async (ctx: MutationCtx, message: Doc<"messages">) => {
  const quiet = Date.now() - (await lastActivity(ctx, message));
  return quiet >= STALE_RUN_MS && quiet >= (await allowedQuiet(ctx, message));
};

/** One reply at a time, so one that fails doesn't keep the others waiting. */
export const interruptStale = internalMutation({
  args: { messageId: v.id("messages") },
  handler: async (ctx, { messageId }) => {
    const message = await ctx.db.get(messageId);
    if (message?.status !== "processing") return;
    if (await isStale(ctx, message)) await interrupt(ctx, message);
  },
});

/** Cron: marks running replies that went quiet as interrupted. */
export const recoverStaleRuns = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const running = await ctx.db
      .query("messages")
      .withIndex("by_status", (q) => q.eq("status", "processing"))
      .take(SWEEP_LIMIT);

    let interrupted = 0;
    for (const message of running) {
      if (!(await isStale(ctx, message))) continue;
      await ctx.scheduler.runAfter(0, internal.runs.interruptStale, {
        messageId: message._id,
      });
      interrupted += 1;
    }
    const orphaned = await sweepOrphanedCommands(ctx, now);
    return { checked: running.length, interrupted, orphaned };
  },
});
