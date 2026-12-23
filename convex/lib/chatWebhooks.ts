/**
 * Messages about runs to Slack and Discord. Each one waits in `chatNotices`
 * until the server (`src/features/notifications/server`), which alone can
 * decrypt the address, has sent it.
 */
import { v, type Infer } from "convex/values";

import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { NoticeStatus } from "./notices";

export const chatService = v.union(v.literal("slack"), v.literal("discord"));
export type ChatService = Infer<typeof chatService>;
export const CHAT_SERVICE_NAMES: Record<ChatService, string> = {
  slack: "Slack",
  discord: "Discord",
};

/** Which runs a webhook hears about: all of them, or only scheduled tasks'. */
export const chatRuns = v.union(v.literal("all"), v.literal("scheduled"));

/** Webhooks per person. */
export const MAX_CHAT_WEBHOOKS = 5;
export const MAX_WEBHOOK_NAME = 40;

/** Old news isn't worth a message: after this a notice is given up. */
export const NOTICE_TTL_MS = 60 * 60_000;
/** Waits between tries; there is one more try than there are waits. */
export const NOTICE_BACKOFF_MS = [30_000, 2 * 60_000, 8 * 60_000, 20 * 60_000];
/** A notice taken for sending this long ago was lost with its server. */
export const CLAIM_MS = 5 * 60_000;

export const listWebhooks = (ctx: QueryCtx, ownerId: string) =>
  ctx.db
    .query("chatWebhooks")
    .withIndex("by_owner", (q) => q.eq("ownerId", ownerId))
    .collect();

/** Whether a webhook is meant to hear about this event of this thread. */
export const wantsNotice = (
  webhook: Doc<"chatWebhooks">,
  thread: Doc<"conversations">,
  status: NoticeStatus,
) =>
  webhook.enabled &&
  webhook.events.includes(status) &&
  (webhook.runs === "all" || thread.scheduleId !== undefined) &&
  (webhook.scope === "all" || webhook.projectIds.includes(thread.projectId));

export const deleteNoticesOf = async (
  ctx: MutationCtx,
  webhookId: Id<"chatWebhooks">,
) => {
  const notices = await ctx.db
    .query("chatNotices")
    .withIndex("by_webhook", (q) => q.eq("webhookId", webhookId))
    .collect();
  for (const { _id } of notices) await ctx.db.delete(_id);
};

/**
 * Leaves a notice for each webhook of whoever started the run that wants to
 * hear about it. It only writes rows, so a run never waits for Slack.
 */
export const queueChatNotices = async (
  ctx: MutationCtx,
  thread: Doc<"conversations">,
  userId: string,
  status: NoticeStatus,
) => {
  const now = Date.now();
  for (const webhook of await listWebhooks(ctx, userId)) {
    if (!wantsNotice(webhook, thread, status)) continue;
    const earlier = await ctx.db
      .query("chatNotices")
      .withIndex("by_webhook", (q) => q.eq("webhookId", webhook._id))
      .collect();
    for (const notice of earlier) {
      if (notice.claimed) continue;
      // Nobody came for it, or its question is not the one to answer now.
      const outdated =
        notice._creationTime <= now - NOTICE_TTL_MS ||
        (notice.conversationId === thread._id && notice.status === "waiting");
      if (outdated) await ctx.db.delete(notice._id);
    }
    await ctx.db.insert("chatNotices", {
      ownerId: userId,
      webhookId: webhook._id,
      conversationId: thread._id,
      status,
      attempts: 0,
      nextAttemptAt: now,
    });
  }
};
