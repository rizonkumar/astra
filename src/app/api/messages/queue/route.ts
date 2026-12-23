import { NextResponse } from "next/server";
import { z } from "zod";

import { requireConversation } from "@/features/conversations/server/agent-runs";
import {
  convexIdSchema,
  emptyMessage,
  hasContent,
  messageBody,
  toExchangeFields,
} from "@/features/conversations/server/message-schema";
import { requestDrain } from "@/features/conversations/server/request-drain";
import { createRateLimiter, RATE_LIMITS } from "@/lib/api/rate-limit";
import { handleRoute, parseBody, requireUserId } from "@/lib/api/route";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";

const limit = createRateLimiter(RATE_LIMITS.read);

const addSchema = z.object(messageBody).refine(hasContent, emptyMessage);

/**
 * Queues a follow-up. It is sent when the thread's reply ends, after the same
 * checks as a normal message.
 */
export const POST = handleRoute("messages/queue", async (request: Request) => {
  const userId = await requireUserId();
  limit(userId);
  const body = await parseBody(request, addSchema);
  const conversationId = body.conversationId as Id<"conversations">;
  await requireConversation(userId, conversationId);

  const id = await convex.mutation(api.queue.enqueue, {
    internalKey: getInternalKey(),
    conversationId,
    userId,
    content: body.message,
    mode: body.mode,
    modelRef: body.modelRef,
    ...toExchangeFields(body),
  });
  // The reply may have ended while this was on its way.
  await requestDrain(conversationId);
  return NextResponse.json({ id });
});

const updateSchema = z.object({
  id: convexIdSchema,
  action: z.enum(["edit", "retry", "hold", "release"]),
  content: z.string().max(20_000).optional(),
});

/** Edits, retries, holds or releases one of the caller's queued messages. */
export const PATCH = handleRoute("messages/queue", async (request: Request) => {
  const userId = await requireUserId();
  limit(userId);
  const body = await parseBody(request, updateSchema);
  const conversationId = await convex.mutation(api.queue.update, {
    internalKey: getInternalKey(),
    userId,
    id: body.id as Id<"queuedMessages">,
    action: body.action,
    content: body.content,
  });
  if (conversationId && body.action !== "hold") {
    await requestDrain(conversationId);
  }
  return NextResponse.json({ found: conversationId !== null });
});

export const DELETE = handleRoute(
  "messages/queue",
  async (request: Request) => {
    const userId = await requireUserId();
    limit(userId);
    const body = await parseBody(request, z.object({ id: convexIdSchema }));
    const conversationId = await convex.mutation(api.queue.remove, {
      internalKey: getInternalKey(),
      userId,
      id: body.id as Id<"queuedMessages">,
    });
    if (conversationId) await requestDrain(conversationId);
    return NextResponse.json({ found: conversationId !== null });
  },
);
