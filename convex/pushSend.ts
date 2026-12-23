"use node";

import { v } from "convex/values";
import { sendNotification } from "web-push";

import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import { noticeStatus } from "./lib/notices";
import { pushConfig } from "./lib/push";
import { isPushEndpoint } from "./lib/pushEndpoint";

/** Old news isn't worth waking a device for. */
const TTL_SECONDS = 60 * 60;
const TIMEOUT_MS = 10_000;
/** The push service no longer knows the subscription. */
const GONE = new Set([404, 410]);

/** Tells each of the owner's browsers about one run. */
export const send = internalAction({
  args: { conversationId: v.id("conversations"), status: noticeStatus },
  handler: async (ctx, args) => {
    const config = pushConfig();
    if (!config) return;
    const message = await ctx.runQuery(internal.push.forSend, args);
    if (!message) return;

    const payload = JSON.stringify(message.payload);
    const dead: string[] = [];
    await Promise.all(
      message.subscriptions.map(async (subscription) => {
        if (!isPushEndpoint(subscription.endpoint)) {
          dead.push(subscription.endpoint);
          return;
        }
        try {
          await sendNotification(subscription, payload, {
            vapidDetails: config,
            TTL: TTL_SECONDS,
            timeout: TIMEOUT_MS,
            urgency: "high",
          });
        } catch (error) {
          const status = (error as { statusCode?: number }).statusCode;
          if (status && GONE.has(status)) dead.push(subscription.endpoint);
          // The endpoint is a secret, so it stays out of the log.
          else console.warn("[push] not delivered", status ?? String(error));
        }
      }),
    );
    if (dead.length) {
      await ctx.runMutation(internal.push.removeDead, { endpoints: dead });
    }
  },
});
