import { NextResponse } from "next/server";
import { z } from "zod";

import { questionsAnswered } from "@/features/conversations/inngest/events";
import { requireOwnedMessage } from "@/features/conversations/server/agent-runs";
import { inngest } from "@/inngest/client";
import { createRateLimiter, RATE_LIMITS } from "@/lib/api/rate-limit";
import {
  handleRoute,
  HttpError,
  parseBody,
  requireUserId,
} from "@/lib/api/route";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";

const limit = createRateLimiter(RATE_LIMITS.read);

const bodySchema = z.object({
  messageId: z.string().min(1),
  answers: z.array(z.string().max(500).nullable()).max(8),
});

/** Answers (or skips) the questions a running reply is waiting on. */
export const POST = handleRoute("messages/answer", async (request: Request) => {
  const userId = await requireUserId();
  limit(userId);
  const body = await parseBody(request, bodySchema);
  const message = await requireOwnedMessage(
    userId,
    body.messageId as Id<"messages">,
  );

  // Check before saving: an answer to a message with no run can't be retried.
  if (!message.runId) {
    throw new HttpError(409, "The agent is no longer waiting for an answer.");
  }
  const accepted = await convex.mutation(api.system.answerQuestions, {
    internalKey: getInternalKey(),
    messageId: message._id,
    answers: body.answers,
  });
  if (!accepted) {
    throw new HttpError(409, "The agent is no longer waiting for an answer.");
  }
  try {
    await inngest.send(
      questionsAnswered.create({
        messageId: message._id,
        runId: message.runId,
        answers: body.answers,
      }),
    );
  } catch (error) {
    // The answer is saved, so a retry would be refused: settle the reply
    // instead of leaving it waiting for an answer that never reaches the agent.
    await convex.mutation(api.system.finishMessage, {
      internalKey: getInternalKey(),
      messageId: message._id,
      runId: message.runId,
      status: "failed",
      error: "Couldn't send your answer to the agent. Try again.",
    });
    throw error;
  }
  return NextResponse.json({ ok: true });
});
