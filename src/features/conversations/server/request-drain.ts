import "server-only";

import { inngest } from "@/inngest/client";

import type { Id } from "../../../../convex/_generated/dataModel";
import { queueReady } from "../inngest/events";

/**
 * Asks for a thread's queue to be checked now. Best effort: the periodic
 * check catches what this misses.
 */
export const requestDrain = async (conversationId: Id<"conversations">) => {
  try {
    await inngest.send(queueReady.create({ conversationId }));
  } catch (error) {
    console.warn("[queue] couldn't ask for a drain", error);
  }
};
