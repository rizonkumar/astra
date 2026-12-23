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

const reasonOf = (error: unknown) => {
  if (error instanceof HttpError) return error.message;
  if (error instanceof ConvexError && typeof error.data === "string") {
    return error.data;
  }
  console.warn("[drain-queue] couldn't send", error);
  return "Something went wrong. Please try again.";
};

/**
 * Sends a thread's next queued message, if its reply has ended. It goes out as
 * whoever queued it, after the same checks as a normal send: rate, access,
 * budget and a key for the model. A refusal stays on the message.
 */
export const drainQueue = async (conversationId: Id<"conversations">) => {
  const internalKey = getInternalKey();
  const item = await convex.query(api.queue.next, {
    internalKey,
    conversationId,
  });
  if (!item) return "idle" as const;
  const { userId, modelRef } = item;
  try {
    await limit(userId);
    await requireConversation(userId, conversationId);
    await requireBudget(userId, modelRef);
    await resolveModel({ userId, purpose: "chat", modelRef });
    const started = await convex.mutation(api.queue.send, {
      internalKey,
      id: item._id,
      content: item.content,
    });
    if (!started) return "idle" as const;
    await dispatchAgentRunOrFail({
      messageId: started.assistantMessageId,
      runId: started.runId,
      conversationId,
      projectId: started.projectId,
      userId,
      modelRef,
      cancelledRuns: started.cancelledRuns,
    });
    return "sent" as const;
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 0;
    // Too many requests: it goes out on a later check.
    if (status === 429) return "later" as const;
    // They can't change this project any more.
    if (status === 403 || status === 404) {
      await convex.mutation(api.queue.drop, { internalKey, id: item._id });
    } else {
      await convex.mutation(api.queue.fail, {
        internalKey,
        id: item._id,
        error: reasonOf(error),
      });
    }
    return "refused" as const;
  }
};
