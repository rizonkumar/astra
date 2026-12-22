import { NextResponse } from "next/server";
import { z } from "zod";

import {
  dispatchCancellations,
  requireConversation,
  requireMessage,
  requireEditableProject,
} from "@/features/conversations/server/agent-runs";
import { createRateLimiter, RATE_LIMITS } from "@/lib/api/rate-limit";
import { handleRoute, parseBody, requireUserId } from "@/lib/api/route";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";

const limit = createRateLimiter(RATE_LIMITS.read);

const bodySchema = z.union([
  z.object({ messageId: z.string().min(1) }),
  z.object({ conversationId: z.string().min(1) }),
  z.object({ projectId: z.string().min(1) }),
]);

/** Cancels one running reply, a thread's, or every running reply in a project. */
export const POST = handleRoute("messages/cancel", async (request: Request) => {
  const userId = await requireUserId();
  limit(userId);
  const body = await parseBody(request, bodySchema);

  let target:
    | { messageId: Id<"messages"> }
    | { conversationId: Id<"conversations"> }
    | { projectId: Id<"projects"> };
  if ("conversationId" in body) {
    const conversation = await requireConversation(
      userId,
      body.conversationId as Id<"conversations">,
    );
    target = { conversationId: conversation._id };
  } else if ("messageId" in body) {
    const message = await requireMessage(
      userId,
      body.messageId as Id<"messages">,
    );
    target = { messageId: message._id };
  } else {
    const projectId = body.projectId as Id<"projects">;
    await requireEditableProject(userId, projectId);
    target = { projectId };
  }

  const cancelledRuns = await convex.mutation(
    api.system.cancelProcessingMessages,
    { internalKey: getInternalKey(), ...target },
  );
  await dispatchCancellations(cancelledRuns);

  return NextResponse.json({
    cancelledMessageIds: cancelledRuns.map(({ messageId }) => messageId),
  });
});
