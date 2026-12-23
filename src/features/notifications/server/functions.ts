import "server-only";

import { cron } from "inngest";

import { queueReady } from "@/features/conversations/inngest/events";
import { inngest } from "@/inngest/client";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../convex/_generated/api";
import { deliverDueNotices } from "./chat-webhooks";
import { chatNoticesReady } from "./request-delivery";

/** Looks at one thread; more than the tries of a message plus some waiting. */
const MAX_ROUNDS = 10;

/**
 * Sends a thread's messages to Slack and Discord, and again later the ones
 * that didn't get through. Runs on their own event when a run asks, and on
 * `queue/ready`, which every run sends as it ends.
 */
export const deliverChatNotices = inngest.createFunction(
  {
    id: "deliver-chat-notices",
    triggers: [chatNoticesReady, queueReady],
    retries: 2,
    concurrency: [{ key: "event.data.conversationId", limit: 1 }],
  },
  async ({ event, step }) => {
    const { conversationId } = event.data;
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const nextAt = await step.run(`send-${round}`, () =>
        deliverDueNotices(conversationId),
      );
      if (nextAt === null) return { rounds: round + 1 };
      await step.sleepUntil(`wait-${round}`, new Date(nextAt));
    }
    return { rounds: MAX_ROUNDS };
  },
);

/** Catches messages nothing else woke: an interrupted run, or a lost event. */
export const checkChatNotices = inngest.createFunction(
  { id: "check-chat-notices", triggers: cron("*/5 * * * *"), retries: 1 },
  async ({ step }) => {
    const threads = await step.run("waiting", () =>
      convex.query(api.chatWebhooks.waiting, {
        internalKey: getInternalKey(),
        now: Date.now(),
      }),
    );
    if (threads.length > 0) {
      await step.sendEvent(
        "deliver",
        threads.map((conversationId) =>
          chatNoticesReady.create({ conversationId }),
        ),
      );
    }
    return { threads: threads.length };
  },
);
