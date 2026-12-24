/**
 * Projects people keep at the top of their list. A pin belongs to one person,
 * so nobody else in a shared project sees it, and the projects query, which
 * every page reads, doesn't have to look at them.
 */
import { ConvexError, v } from "convex/values";

import type { Id } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { verifyAuth, verifyProjectAccess } from "./lib/guards";

const MAX_PINS = 100;

export const findPin = (
  ctx: QueryCtx,
  projectId: Id<"projects">,
  userId: string,
) =>
  ctx.db
    .query("projectPins")
    .withIndex("by_project_user", (q) =>
      q.eq("projectId", projectId).eq("userId", userId),
    )
    .unique();

const pinsOf = (ctx: QueryCtx, userId: string) =>
  ctx.db
    .query("projectPins")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .take(MAX_PINS);

/**
 * The projects the caller pinned. One in Recently deleted stays in it, so it
 * comes back pinned.
 */
export const list = query({
  args: {},
  handler: async (ctx) => {
    const { subject } = await verifyAuth(ctx);
    return (await pinsOf(ctx, subject)).map(({ projectId }) => projectId);
  },
});

/** Pins a project for the caller only, or unpins it. */
export const set = mutation({
  args: { projectId: v.id("projects"), pinned: v.boolean() },
  handler: async (ctx, { projectId, pinned }) => {
    const { userId } = await verifyProjectAccess(ctx, projectId, "view");
    const pin = await findPin(ctx, projectId, userId);
    if (!pinned) {
      if (pin) await ctx.db.delete(pin._id);
      return;
    }
    if (pin) return;
    if ((await pinsOf(ctx, userId)).length >= MAX_PINS) {
      throw new ConvexError(
        `You can pin up to ${MAX_PINS} projects. Unpin one first.`,
      );
    }
    await ctx.db.insert("projectPins", { projectId, userId });
  },
});
