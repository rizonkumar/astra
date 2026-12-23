/** The browsers that asked to be told about runs while Flint is closed. */
import { v } from "convex/values";

import { redactSecrets } from "../src/lib/redact-secrets";
import {
  internalMutation,
  internalQuery,
  mutation,
  query,
} from "./_generated/server";
import { getLiveProject, getLiveThread, getProjectRole } from "./lib/guards";
import { RUN_NOTICES, threadTag } from "./lib/notices";
import { pushConfig } from "./lib/push";
import { arePushKeys, isPushEndpoint } from "./lib/pushEndpoint";
import { fail } from "./lib/paths";

/** Browsers per person; the oldest makes room for a new one. */
export const MAX_SUBSCRIPTIONS = 10;
const MAX_TITLE_CHARS = 80;

export const noticeStatus = v.union(
  v.literal("waiting"),
  v.literal("completed"),
  v.literal("failed"),
  v.literal("budget"),
);

/** What a browser subscribes with; null when push isn't set up. */
export const publicKey = query({
  args: {},
  handler: () => pushConfig()?.publicKey ?? null,
});

/** Keeps this browser's subscription for the signed-in user, and only them. */
export const subscribe = mutation({
  args: { endpoint: v.string(), p256dh: v.string(), auth: v.string() },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return fail("Unauthorized");
    if (
      !isPushEndpoint(args.endpoint) ||
      !arePushKeys(args.p256dh, args.auth)
    ) {
      return fail("This browser's notification service isn't supported.");
    }
    const ownerId = identity.subject;
    const same = await ctx.db
      .query("pushSubscriptions")
      .withIndex("by_endpoint", (q) => q.eq("endpoint", args.endpoint))
      .collect();
    const kept = same.find(
      (row) =>
        row.ownerId === ownerId &&
        row.p256dh === args.p256dh &&
        row.auth === args.auth,
    );
    for (const row of same) {
      if (row !== kept) await ctx.db.delete(row._id);
    }
    if (kept) return;

    const mine = await ctx.db
      .query("pushSubscriptions")
      .withIndex("by_owner", (q) => q.eq("ownerId", ownerId))
      .collect();
    for (const row of mine.slice(
      0,
      Math.max(0, mine.length - MAX_SUBSCRIPTIONS + 1),
    )) {
      await ctx.db.delete(row._id);
    }
    await ctx.db.insert("pushSubscriptions", { ownerId, ...args });
  },
});

/**
 * Forgets one browser. It works signed out, which is when a browser that
 * signed out calls it: only that browser knows its endpoint.
 */
export const unsubscribe = mutation({
  args: { endpoint: v.string() },
  handler: async (ctx, { endpoint }) => {
    const rows = await ctx.db
      .query("pushSubscriptions")
      .withIndex("by_endpoint", (q) => q.eq("endpoint", endpoint))
      .collect();
    for (const row of rows) await ctx.db.delete(row._id);
  },
});

/** What to send where, or null when there is nothing to say any more. */
export const forSend = internalQuery({
  args: { conversationId: v.id("conversations"), status: noticeStatus },
  handler: async (ctx, { conversationId, status }) => {
    const thread = await getLiveThread(ctx, conversationId);
    if (!thread?.ownerId || thread.archivedAt !== undefined) return null;
    // Answered in the meantime.
    if (status === "waiting" && !thread.awaitingAnswer) return null;
    const project = await getLiveProject(ctx, thread.projectId);
    const ownerId = thread.ownerId;
    if (!project || !(await getProjectRole(ctx, project, ownerId))) return null;

    const subscriptions = await ctx.db
      .query("pushSubscriptions")
      .withIndex("by_owner", (q) => q.eq("ownerId", ownerId))
      .collect();
    return {
      subscriptions: subscriptions.map(({ endpoint, p256dh, auth }) => ({
        endpoint,
        keys: { p256dh, auth },
      })),
      // Only the thread's name and what happened: nothing that was written.
      payload: {
        title: redactSecrets(thread.title).slice(0, MAX_TITLE_CHARS),
        body: RUN_NOTICES[status],
        tag: threadTag(thread._id),
        thread: { _id: thread._id, projectId: thread.projectId },
      },
    };
  },
});

/** Drops subscriptions the push service says are gone. */
export const removeDead = internalMutation({
  args: { endpoints: v.array(v.string()) },
  handler: async (ctx, { endpoints }) => {
    for (const endpoint of endpoints) {
      const rows = await ctx.db
        .query("pushSubscriptions")
        .withIndex("by_endpoint", (q) => q.eq("endpoint", endpoint))
        .collect();
      for (const row of rows) await ctx.db.delete(row._id);
    }
  },
});
