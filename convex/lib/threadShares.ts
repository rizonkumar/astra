/**
 * What the public page of a shared thread is made of. These are all the
 * fields there are: the tables hold nothing else, so a field added to
 * messages later can't become public unless it is added here too.
 */
import { v, type Infer } from "convex/values";

import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

export const sharedOutcome = v.union(
  v.literal("completed"),
  v.literal("stopped"),
  v.literal("failed"),
);

/** Which glyph a work-log row gets. */
export const sharedWorkKind = v.union(
  v.literal("read"),
  v.literal("search"),
  v.literal("web"),
  v.literal("package"),
  v.literal("database"),
  v.literal("command"),
  v.literal("check"),
  v.literal("view"),
  v.literal("create"),
  v.literal("edit"),
  v.literal("delete"),
  v.literal("question"),
  v.literal("tool"),
  v.literal("helper"),
);

/** One thing the agent did: what, and to what. Never what came back. */
export const sharedWork = v.object({
  kind: sharedWorkKind,
  label: v.string(),
  detail: v.optional(v.string()),
  failed: v.optional(v.boolean()),
});

export const sharedPlanStep = v.object({
  title: v.string(),
  status: v.union(
    v.literal("pending"),
    v.literal("in_progress"),
    v.literal("done"),
  ),
});

export const sharedProposal = v.object({
  title: v.string(),
  summary: v.optional(v.string()),
  steps: v.array(
    v.object({ title: v.string(), detail: v.optional(v.string()) }),
  ),
  files: v.array(
    v.object({
      path: v.string(),
      change: v.union(
        v.literal("create"),
        v.literal("edit"),
        v.literal("delete"),
      ),
      note: v.optional(v.string()),
    }),
  ),
});

export const sharedFile = v.object({
  path: v.string(),
  kind: v.union(
    v.literal("added"),
    v.literal("modified"),
    v.literal("deleted"),
  ),
  /** Null when the diff isn't shown. */
  added: v.union(v.number(), v.null()),
  removed: v.union(v.number(), v.null()),
  /**
   * "hidden": all that changed was redacted. "large": too big to show.
   * "missing": Flint didn't keep the file as this reply left it.
   */
  diff: v.union(
    v.literal("shown"),
    v.literal("hidden"),
    v.literal("large"),
    v.literal("missing"),
  ),
});

export const sharedTurn = v.union(
  v.object({
    role: v.literal("user"),
    text: v.string(),
    /** How many files came with it; they aren't shared. */
    attachments: v.number(),
  }),
  v.object({
    role: v.literal("assistant"),
    text: v.string(),
    outcome: sharedOutcome,
    error: v.optional(v.string()),
    plan: v.array(sharedPlanStep),
    proposal: v.optional(sharedProposal),
    work: v.array(sharedWork),
    files: v.array(sharedFile),
  }),
);

/** Lines start with "+", "-" or " ", like in a patch. */
export const sharedHunk = v.object({
  oldStart: v.number(),
  newStart: v.number(),
  lines: v.array(v.string()),
});

export const sharedDiff = v.object({
  /** The turn it belongs to, and the path as that turn lists it. */
  order: v.number(),
  path: v.string(),
  hunks: v.array(sharedHunk),
  /** Lines left out at the end. */
  hiddenLines: v.number(),
});

export type SharedTurn = Infer<typeof sharedTurn>;
export type SharedReply = Extract<SharedTurn, { role: "assistant" }>;
export type SharedWork = Infer<typeof sharedWork>;
export type SharedFile = Infer<typeof sharedFile>;
export type SharedDiff = Infer<typeof sharedDiff>;
export type SharedHunk = Infer<typeof sharedHunk>;
export type SharedProposal = Infer<typeof sharedProposal>;

export const findThreadShare = (
  ctx: QueryCtx,
  conversationId: Id<"conversations">,
) =>
  ctx.db
    .query("threadShares")
    .withIndex("by_conversation", (q) => q.eq("conversationId", conversationId))
    .unique();

/** Ends a thread's link at once; what it showed goes in the background. */
export const removeThreadShare = async (
  ctx: MutationCtx,
  conversationId: Id<"conversations">,
) => {
  const share = await findThreadShare(ctx, conversationId);
  if (!share) return;
  await ctx.db.delete("threadShares", share._id);
  await ctx.scheduler.runAfter(0, internal.threadSharing.purge, {
    shareId: share._id,
  });
};
