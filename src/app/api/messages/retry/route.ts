import { NextResponse } from "next/server";
import { z } from "zod";

import {
  dispatchAgentRun,
  requireOwnedMessage,
} from "@/features/conversations/server/agent-runs";
import { handleRoute, parseBody, requireUserId } from "@/lib/api/route";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";

const bodySchema = z.object({
  messageId: z.string().min(1),
  modelRef: z.string().min(1).optional(),
  /** Retry in another mode, e.g. Ask after the model's tool calls failed. */
  mode: z.enum(["ask", "agent", "plan"]).optional(),
});

/** Regenerates a failed or cancelled assistant reply in place. */
export const POST = handleRoute("messages/retry", async (request: Request) => {
  const userId = await requireUserId();
  const body = await parseBody(request, bodySchema);
  const message = await requireOwnedMessage(
    userId,
    body.messageId as Id<"messages">,
  );

  const { cancelledMessageIds, runId } = await convex.mutation(
    api.system.resetMessageForRetry,
    { internalKey: getInternalKey(), messageId: message._id, mode: body.mode },
  );

  await dispatchAgentRun({
    messageId: message._id,
    runId,
    conversationId: message.conversationId,
    projectId: message.projectId,
    userId,
    modelRef: body.modelRef,
    cancelledMessageIds,
  });

  return NextResponse.json({ messageId: message._id });
});
