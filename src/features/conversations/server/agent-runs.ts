import "server-only";

import { inngest } from "@/inngest/client";
import { HttpError } from "@/lib/api/route";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import type { ProjectRole } from "../../../../convex/lib/guards";
import { messageCancelled, messageSent } from "../inngest/events";

/** Agent runs change the project, so they take someone who may edit it. */
const requireEditor = (role: ProjectRole | null, what: string) => {
  if (role === null) throw new HttpError(404, `${what} not found`);
  if (role === "viewer") {
    throw new HttpError(403, "You can view this project but not change it.");
  }
};

/** Loads a conversation in a project the user may edit, or throws. */
export const requireConversation = async (
  userId: string,
  conversationId: Id<"conversations">,
) => {
  const found = await convex.query(api.system.getConversation, {
    internalKey: getInternalKey(),
    conversationId,
    userId,
  });
  if (!found) throw new HttpError(404, "Conversation not found");
  requireEditor(found.role, "Conversation");
  return found.conversation;
};

/** Loads a message in a project the user may edit, or throws. */
export const requireMessage = async (
  userId: string,
  messageId: Id<"messages">,
) => {
  const found = await convex.query(api.system.getMessage, {
    internalKey: getInternalKey(),
    messageId,
    userId,
  });
  if (!found) throw new HttpError(404, "Message not found");
  requireEditor(found.role, "Message");
  return found.message;
};

/**
 * Loads a reply whose run the user started. Its questions can be approvals to
 * use their tools and their browser, so nobody else may answer them.
 */
export const requireOwnRun = async (
  userId: string,
  messageId: Id<"messages">,
) => {
  const found = await convex.query(api.system.getMessage, {
    internalKey: getInternalKey(),
    messageId,
    userId,
  });
  if (!found) throw new HttpError(404, "Message not found");
  requireEditor(found.role, "Message");
  if ((found.message.userId ?? found.ownerId) !== userId) {
    throw new HttpError(403, "Only whoever started this run can answer.");
  }
  return found.message;
};

/** Throws unless the user may edit the project. */
export const requireEditableProject = async (
  userId: string,
  projectId: Id<"projects">,
) => {
  const role = await convex.query(api.system.getRole, {
    internalKey: getInternalKey(),
    projectId,
    userId,
  });
  requireEditor(role, "Project");
};

/** A run the database stopped. Replies from before `runId` have none. */
interface CancelledRun {
  messageId: Id<"messages">;
  runId?: string;
}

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
  cancelledRuns?: CancelledRun[];
}) => {
  const { cancelledRuns = [], ...data } = run;
  await inngest.send([
    ...cancelledRuns.map((cancelled) => messageCancelled.create(cancelled)),
    messageSent.create(data),
  ]);
};

/**
 * Stops background runs for replies already marked cancelled. Best effort:
 * the database is the source of truth, so Stop still clears a run when the
 * worker (or Inngest itself) is gone; a run that comes back later finds its
 * reply settled and stops writing.
 */
export const dispatchCancellations = async (runs: CancelledRun[]) => {
  if (runs.length === 0) return;
  try {
    await inngest.send(runs.map((run) => messageCancelled.create(run)));
  } catch (error) {
    console.warn("[agent-runs] couldn't send cancellation events", error);
  }
};
