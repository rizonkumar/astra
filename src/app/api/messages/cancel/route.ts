import { NextResponse } from "next/server";
import { z } from "zod";

import {
  dispatchCancellations,
  requireOwnedMessage,
  requireOwnedProject,
} from "@/features/conversations/server/agent-runs";
import { handleRoute, parseBody, requireUserId } from "@/lib/api/route";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";

const bodySchema = z.union([
  z.object({ messageId: z.string().min(1) }),
  z.object({ projectId: z.string().min(1) }),
]);

/** Cancels one running reply, or every running reply in a project. */
export const POST = handleRoute("messages/cancel", async (request: Request) => {
  const userId = await requireUserId();
  const body = await parseBody(request, bodySchema);

  let target: { messageId: Id<"messages"> } | { projectId: Id<"projects"> };
  if ("messageId" in body) {
    const message = await requireOwnedMessage(
      userId,
      body.messageId as Id<"messages">,
    );
    target = { messageId: message._id };
  } else {
    const projectId = body.projectId as Id<"projects">;
    await requireOwnedProject(userId, projectId);
    target = { projectId };
  }

  const cancelledMessageIds = await convex.mutation(
    api.system.cancelProcessingMessages,
    { internalKey: getInternalKey(), ...target },
  );
  await dispatchCancellations(cancelledMessageIds);

  return NextResponse.json({ cancelledMessageIds });
});
