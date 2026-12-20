import { NextResponse } from "next/server";
import { z } from "zod";

import { questionsAnswered } from "@/features/conversations/inngest/events";
import { requireOwnedMessage } from "@/features/conversations/server/agent-runs";
import { inngest } from "@/inngest/client";
import {
  handleRoute,
  HttpError,
  parseBody,
  requireUserId,
} from "@/lib/api/route";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";

const bodySchema = z.object({
  messageId: z.string().min(1),
  answers: z.array(z.string().max(500).nullable()).max(8),
});

/** Answers (or skips) the questions a running reply is waiting on. */
export const POST = handleRoute("messages/answer", async (request: Request) => {
  const userId = await requireUserId();
  const body = await parseBody(request, bodySchema);
  const message = await requireOwnedMessage(
    userId,
    body.messageId as Id<"messages">,
  );

  const accepted = await convex.mutation(api.system.answerQuestions, {
    internalKey: getInternalKey(),
    messageId: message._id,
    answers: body.answers,
  });
  if (!accepted) {
    throw new HttpError(409, "The agent is no longer waiting for an answer.");
  }
  await inngest.send(
    questionsAnswered.create({
      messageId: message._id,
      answers: body.answers,
    }),
  );
  return NextResponse.json({ ok: true });
});
