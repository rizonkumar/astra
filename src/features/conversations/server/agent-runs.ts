import "server-only";

import { inngest } from "@/inngest/client";
import { HttpError } from "@/lib/api/route";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { messageCancelled, messageSent } from "../inngest/events";

/** Loads a conversation the user owns, or throws a 404. */
export const requireOwnedConversation = async (
  userId: string,
  conversationId: Id<"conversations">,
) => {
  const found = await convex.query(api.system.getConversation, {
    internalKey: getInternalKey(),
    conversationId,
  });
  if (!found || found.ownerId !== userId) {
    throw new HttpError(404, "Conversation not found");
  }
  return found.conversation;
};

/** Loads a message the user owns, or throws a 404. */
export const requireOwnedMessage = async (
  userId: string,
  messageId: Id<"messages">,
) => {
  const found = await convex.query(api.system.getMessage, {
    internalKey: getInternalKey(),
    messageId,
  });
  if (!found || found.ownerId !== userId) {
    throw new HttpError(404, "Message not found");
  }
  return found.message;
};

/** Throws a 404 unless the user owns the project. */
export const requireOwnedProject = async (
  userId: string,
  projectId: Id<"projects">,
) => {
  const ownerId = await convex.query(api.system.getProjectOwner, {
    internalKey: getInternalKey(),
    projectId,
  });
  if (ownerId !== userId) {
    throw new HttpError(404, "Project not found");
  }
};

/**
 * Starts the agent for `messageId` and stops background runs for replies the
 * database already marked cancelled, in a single Inngest request.
 */
export const dispatchAgentRun = async (run: {
  messageId: Id<"messages">;
  runId: string;
  conversationId: Id<"conversations">;
  projectId: Id<"projects">;
  userId: string;
  modelRef?: string;
  cancelledMessageIds?: Id<"messages">[];
}) => {
  const { cancelledMessageIds = [], ...data } = run;
  await inngest.send([
    ...cancelledMessageIds.map((messageId) =>
      messageCancelled.create({ messageId }),
    ),
    messageSent.create(data),
  ]);
};

/**
 * Stops background runs for replies already marked cancelled. Best effort:
 * the database is the source of truth, so Stop still clears a run when the
 * worker (or Inngest itself) is gone; a run that comes back later finds its
 * reply settled and stops writing.
 */
export const dispatchCancellations = async (messageIds: Id<"messages">[]) => {
  if (messageIds.length === 0) return;
  try {
    await inngest.send(
      messageIds.map((messageId) => messageCancelled.create({ messageId })),
    );
  } catch (error) {
    console.warn("[agent-runs] couldn't send cancellation events", error);
  }
};
