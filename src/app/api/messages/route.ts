import { NextResponse } from "next/server";
import { z } from "zod";

import { requireConversation } from "@/features/conversations/server/agent-runs";
import {
  convexIdSchema,
  emptyMessage,
  hasContent,
  messageBody,
  reuseSchema,
  toExchangeFields,
} from "@/features/conversations/server/message-schema";
import { requireBudget } from "@/features/usage/server/budget";
import { resolveModel } from "@/lib/ai";
import { sharedRateLimiter } from "@/lib/api/rate-limit";
import { dispatchAgentRunOrFail } from "@/lib/api/dispatch";
import { handleRoute, parseBody, requireUserId } from "@/lib/api/route";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

const limit = sharedRateLimiter("run");

const bodySchema = z
  .object({
    ...messageBody,
    /** A Plan-mode reply whose plan this Agent run builds. */
    buildsPlan: convexIdSchema.optional(),
    /** The sender's earlier prompt this is an edited version of. */
    reuse: reuseSchema.optional(),
  })
  .refine(hasContent, emptyMessage);

/** Saves the user's message and starts the agent on a reply. */
export const POST = handleRoute("messages", async (request: Request) => {
  const userId = await requireUserId();
  await limit(userId);
  const body = await parseBody(request, bodySchema);
  const conversationId = body.conversationId as Id<"conversations">;

  await requireConversation(userId, conversationId);
  await requireBudget(userId, body.modelRef);
  // Fails here, before anything is saved, when there is no key for the model.
  await resolveModel({ userId, purpose: "chat", modelRef: body.modelRef });

  const { assistantMessageId, projectId, cancelledRuns, runId } =
    await convex.mutation(api.system.startExchange, {
      internalKey: getInternalKey(),
      conversationId,
      userId,
      content: body.message,
      mode: body.mode,
      ...toExchangeFields(body),
      buildsPlan: body.buildsPlan as Id<"messages"> | undefined,
      ...(body.reuse && {
        reuse: {
          messageId: body.reuse.messageId as Id<"messages">,
          storageIds: body.reuse.storageIds as Id<"_storage">[],
        },
      }),
    });

  await dispatchAgentRunOrFail({
    messageId: assistantMessageId,
    runId,
    conversationId,
    projectId,
    userId,
    modelRef: body.modelRef,
    cancelledRuns,
  });

  return NextResponse.json({ messageId: assistantMessageId });
});
