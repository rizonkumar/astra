import { redactSecrets } from "../../src/lib/redact-secrets";
import type { Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { getLiveProject, getLiveThread, getProjectRole } from "./guards";
import type { NoticeStatus } from "./notices";

/**
 * What a notice that leaves Flint may say about a thread, or null when there
 * is nothing to say to `userId` any more: the question was answered, the
 * thread was archived or deleted, or they left the project. Only names, never
 * anything that was written in the thread.
 */
export const readNoticeThread = async (
  ctx: QueryCtx,
  conversationId: Id<"conversations">,
  status: NoticeStatus,
  userId?: string,
) => {
  const thread = await getLiveThread(ctx, conversationId);
  if (!thread?.ownerId || thread.archivedAt !== undefined) return null;
  // Answered in the meantime.
  if (status === "waiting" && !thread.awaitingAnswer) return null;
  const project = await getLiveProject(ctx, thread.projectId);
  const recipient = userId ?? thread.ownerId;
  if (!project || !(await getProjectRole(ctx, project, recipient))) return null;
  return {
    recipient,
    threadId: thread._id,
    projectId: project._id,
    title: redactSecrets(thread.title),
    projectName: redactSecrets(project.name),
  };
};
