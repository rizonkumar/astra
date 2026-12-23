/** Telling someone's closed browsers about a run (sent by `pushSend.ts`). */
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import type { NoticeStatus } from "./notices";

/**
 * The server's Web Push keys, or null when push isn't set up: it is optional,
 * and without it everything else works.
 */
export const pushConfig = () => {
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) return null;
  return {
    publicKey,
    privateKey,
    // Push services ask who is sending; a `mailto:` or `https:` address.
    subject: process.env.VAPID_SUBJECT || "https://github.com/rizonkumar/astra",
  };
};

/**
 * Schedules a push to the thread's owner, if push is set up and one of their
 * browsers asked for it. Call it where a run finishes, fails or asks.
 */
export const notifyThread = async (
  ctx: MutationCtx,
  conversationId: Id<"conversations">,
  status: NoticeStatus,
) => {
  if (!pushConfig()) return;
  const ownerId = (await ctx.db.get(conversationId))?.ownerId;
  if (!ownerId) return;
  const subscribed = await ctx.db
    .query("pushSubscriptions")
    .withIndex("by_owner", (q) => q.eq("ownerId", ownerId))
    .first();
  if (!subscribed) return;
  await ctx.scheduler.runAfter(0, internal.pushSend.send, {
    conversationId,
    status,
  });
};
