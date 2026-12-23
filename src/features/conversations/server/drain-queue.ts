import "server-only";

import { ConvexError } from "convex/values";

import { requireBudget } from "@/features/usage/server/budget";
import { resolveModel } from "@/lib/ai";
import { sharedRateLimiter } from "@/lib/api/rate-limit";
import { dispatchAgentRunOrFail } from "@/lib/api/dispatch";
import { HttpError } from "@/lib/api/route";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { requireConversation } from "./agent-runs";

const limit = sharedRateLimiter("run");

/**
 * Why a send was refused, or null when it only went wrong (a dropped
 * connection, a server error) and is worth trying again.
 */
const refusalOf = (error: unknown) => {
  if (error instanceof HttpError) {
    const { status, message } = error;
    return status >= 400 && status < 500 ? { status, message } : null;
  }
  if (error instanceof ConvexError) {
    const message =
      typeof error.data === "string"
        ? error.data
        : "Something went wrong. Please try again.";
    return { status: 0, message };
  }
  return null;
};

/**
 * Sends a thread's next queued message, if its reply has ended. It goes out as
 * whoever queued it, after the same checks as a normal send: rate, access,
 * budget and a key for the model. A refusal stays on the message; anything
 * else is thrown, to be retried. Retrying can't send twice: sending takes the
 * message off the queue in the same step.
 */
export const drainQueue = async (conversationId: Id<"conversations">) => {
  const internalKey = getInternalKey();
  const item = await convex.query(api.queue.next, {
    internalKey,
    conversationId,
  });
  if (!item) return "idle" as const;
  const { userId, modelRef } = item;
  let started;
  try {
    await limit(userId);
    await requireConversation(userId, conversationId);
    await requireBudget(userId, modelRef);
    await resolveModel({ userId, purpose: "chat", modelRef });
    started = await convex.mutation(api.queue.send, {
      internalKey,
      id: item._id,
      content: item.content,
    });
  } catch (error) {
    const refusal = refusalOf(error);
    if (!refusal) throw error;
    // Too many requests: it goes out on a later check.
    if (refusal.status === 429) return "later" as const;
    // They can't change this project any more.
    if (refusal.status === 403 || refusal.status === 404) {
      await convex.mutation(api.queue.drop, { internalKey, id: item._id });
    } else {
      await convex.mutation(api.queue.fail, {
        internalKey,
        id: item._id,
        error: refusal.message,
      });
    }
    return "refused" as const;
  }
  if (!started) return "idle" as const;
  try {
    await dispatchAgentRunOrFail({
      messageId: started.assistantMessageId,
      runId: started.runId,
      conversationId,
      projectId: started.projectId,
      userId,
      modelRef,
      cancelledRuns: started.cancelledRuns,
    });
  } catch (error) {
    // The message is in the thread and its reply says it failed: retrying
    // here would send the next one on top of it.
    console.warn("[drain-queue] couldn't start the reply", error);
  }
  return "sent" as const;
};
