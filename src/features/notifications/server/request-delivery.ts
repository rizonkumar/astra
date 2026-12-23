import "server-only";

import { eventType, staticSchema } from "inngest";

import { inngest } from "@/inngest/client";

import type { Id } from "../../../../convex/_generated/dataModel";

/** A thread may have messages for Slack or Discord to send. */
export const chatNoticesReady = eventType("chat-notices/ready", {
  schema: staticSchema<{ conversationId: Id<"conversations"> }>(),
});

/**
 * Asks for a thread's messages to be sent now. Best effort: the run goes on
 * without it, and the periodic check catches what this misses.
 */
export const requestChatDelivery = async (
  conversationId: Id<"conversations">,
) => {
  try {
    await inngest.send(chatNoticesReady.create({ conversationId }));
  } catch (error) {
    console.warn("[chat-notices] couldn't ask for delivery", error);
  }
};
