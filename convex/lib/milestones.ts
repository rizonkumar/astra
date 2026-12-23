import type { MutationCtx, QueryCtx } from "../_generated/server";

/** The steps from signing up to a first reply, in order. */
export type Milestone = "keyAt" | "projectAt" | "replyAt";

export const findMilestones = (ctx: QueryCtx | MutationCtx, userId: string) =>
  ctx.db
    .query("milestones")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .unique();

/**
 * Notes the first time someone gets to a step. Only people who opened the app
 * since this is counted have a row; see `milestones.arrive`.
 */
export const reachMilestone = async (
  ctx: MutationCtx,
  userId: string,
  milestone: Milestone,
) => {
  const row = await findMilestones(ctx, userId);
  if (row && row[milestone] === undefined) {
    await ctx.db.patch(row._id, { [milestone]: Date.now() });
  }
};
