/**
 * Telling someone about a run while Flint is closed: in their browsers (sent
 * by `pushSend.ts`), and in Slack and Discord (see `chatWebhooks.ts`).
 */
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { queueChatNotices } from "./chatWebhooks";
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

const schedulePush = async (
  ctx: MutationCtx,
  conversationId: Id<"conversations">,
  ownerId: string,
  status: NoticeStatus,
) => {
  if (!pushConfig()) return;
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

/**
 * Tells people outside the page what happened to a run: a push to the
 * thread's owner and messages to the Slack and Discord of whoever started
 * the run, where they asked for it. Call it where a run finishes, fails or
 * asks, once per event.
 */
export const notifyThread = async (
  ctx: MutationCtx,
  { conversationId, userId }: Doc<"messages">,
  status: NoticeStatus,
) => {
  const thread = await ctx.db.get(conversationId);
  if (!thread?.ownerId) return;
  await schedulePush(ctx, conversationId, thread.ownerId, status);
  await queueChatNotices(ctx, thread, userId ?? thread.ownerId, status);
};
