import { NextResponse } from "next/server";
import { z } from "zod";

import { isUsable } from "@/features/conversations/lib/thread-memory";
import { requireConversation } from "@/features/conversations/server/agent-runs";
import { summarizeThread } from "@/features/conversations/server/summarize-thread";
import { requireBudget } from "@/features/usage/server/budget";
import { describeAiError, estimateCostUsd, resolveModel } from "@/lib/ai";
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

/** The model call has to fit inside the request. */
export const maxDuration = 120;
const SUMMARY_TIMEOUT_MS = 110_000;

const limit = createRateLimiter(RATE_LIMITS.expensive);

const bodySchema = z.object({
  conversationId: z.string().min(1).max(64),
  modelRef: z.string().min(1).optional(),
});

/** Summarises a thread now, so its next reply starts with a small context. */
export const POST = handleRoute(
  "messages/compact",
  async (request: Request) => {
    const userId = await requireUserId();
    limit(userId);
    const body = await parseBody(request, bodySchema);
    const conversation = await requireConversation(
      userId,
      body.conversationId as Id<"conversations">,
    );
    if (conversation.status === "processing") {
      throw new HttpError(409, "Wait for the reply to finish, then compact");
    }

    await requireBudget(userId, body.modelRef);

    const internalKey = getInternalKey();
    const { summary, messages } = await convex.query(
      api.system.getThreadHistory,
      { internalKey, conversationId: conversation._id },
    );
    const usable = messages.filter(isUsable);
    const through = usable.at(-1);
    if (!through || usable.length < 2) {
      throw new HttpError(400, "There's nothing new to summarise yet");
    }

    let resolved: Awaited<ReturnType<typeof resolveModel>> | undefined;
    let result: Awaited<ReturnType<typeof summarizeThread>>;
    try {
      resolved = await resolveModel({
        userId,
        purpose: "chat",
        modelRef: body.modelRef,
      });
      result = await summarizeThread({
        resolved,
        messages: usable,
        previous: summary ?? undefined,
        abortSignal: AbortSignal.any([
          request.signal,
          AbortSignal.timeout(SUMMARY_TIMEOUT_MS),
        ]),
      });
    } catch (error) {
      const described = describeAiError(error, resolved?.provider);
      if (described) throw new HttpError(described.status, described.message);
      console.error("[messages/compact] summary failed", error);
      throw new HttpError(502, "Couldn't summarise the thread. Try again.");
    }

    const saved = await convex.mutation(api.system.setThreadMemory, {
      internalKey,
      conversationId: conversation._id,
      userId,
      throughMessageId: through._id,
      summary: result.summary,
      usage: {
        ...result.usage,
        costUsd: estimateCostUsd(resolved.modelRef, result.usage),
      },
      modelId: resolved.modelRef,
    });
    if (!saved) {
      throw new HttpError(409, "The thread changed meanwhile. Try again.");
    }
    return NextResponse.json({ messages: usable.length });
  },
);
