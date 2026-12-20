import { NextResponse } from "next/server";
import { z } from "zod";

import {
  dispatchAgentRun,
  requireOwnedConversation,
} from "@/features/conversations/server/agent-runs";
import { handleRoute, parseBody, requireUserId } from "@/lib/api/route";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

const bodySchema = z.object({
  conversationId: z.string().min(1),
  message: z.string().trim().min(1, "Message cannot be empty").max(20_000),
  modelRef: z.string().min(1).optional(),
});

/** Saves the user's message and starts the agent on a reply. */
export const POST = handleRoute("messages", async (request: Request) => {
  const userId = await requireUserId();
  const body = await parseBody(request, bodySchema);
  const conversationId = body.conversationId as Id<"conversations">;

  await requireOwnedConversation(userId, conversationId);

  const { assistantMessageId, projectId, cancelledMessageIds, runId } =
    await convex.mutation(api.system.startExchange, {
      internalKey: getInternalKey(),
      conversationId,
      content: body.message,
    });

  await dispatchAgentRun({
    messageId: assistantMessageId,
    runId,
    conversationId,
    projectId,
    userId,
    modelRef: body.modelRef,
    cancelledMessageIds,
  });

  return NextResponse.json({ messageId: assistantMessageId });
});
