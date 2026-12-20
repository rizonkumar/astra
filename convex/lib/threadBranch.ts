/**
 * Ties a thread to its branch: created by the thread's first message,
 * reopened when a merged or discarded branch's thread gets a new message.
 */
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import {
  deleteEntriesBatch,
  requireOpenBranch,
  uniqueBranchName,
} from "./branches";
import { fail } from "./paths";

/**
 * The open branch a thread's next run works on, or null for main-line
 * threads. `text` names a branch created now ("flint/<slug of text>").
 */
export const ensureThreadBranch = async (
  ctx: MutationCtx,
  conversation: Doc<"conversations">,
  ownerId: string,
  text: string,
) => {
  if (!conversation.onBranch) return null;
  const now = Date.now();
  if (conversation.branchId) {
    const branch = await ctx.db.get(conversation.branchId);
    if (branch?.status === "open") return branch._id;
    if (branch) {
      // Merged or discarded: start it again from main as it is now, without
      // rows a discard's background purge hasn't reached yet.
      while (!(await deleteEntriesBatch(ctx, branch._id))) {
        // A layer holds at most a few hundred rows; this ends quickly.
      }
      await ctx.db.patch(branch._id, {
        status: "open",
        baseAt: now,
        changes: 0,
        mergedAt: undefined,
        pr: undefined,
        updatedAt: now,
      });
      return branch._id;
    }
  }
  const branchId = await ctx.db.insert("branches", {
    projectId: conversation.projectId,
    ownerId,
    conversationId: conversation._id,
    name: await uniqueBranchName(
      ctx,
      conversation.projectId,
      text.trim() || conversation.title,
    ),
    status: "open",
    baseAt: now,
    changes: 0,
    updatedAt: now,
  });
  await ctx.db.patch(conversation._id, { branchId });
  return branchId;
};

/**
 * The branch an agent file operation works on, checked against the run: a
 * run on a branch thread may only write to that branch, and a main-line run
 * only to main. Null means main.
 */
export const resolveWriteBranch = async (
  ctx: QueryCtx,
  projectId: Id<"projects">,
  branchId: Id<"branches"> | undefined,
  message: Doc<"messages"> | null,
) => {
  if (message) {
    const conversation = await ctx.db.get(message.conversationId);
    const threadBranch = conversation?.onBranch
      ? conversation.branchId
      : undefined;
    if (threadBranch !== branchId) {
      fail(
        threadBranch
          ? "This thread works on a branch; its run can't change main."
          : "This thread works on main; its run can't change a branch.",
      );
    }
  }
  return branchId ? await requireOpenBranch(ctx, projectId, branchId) : null;
};
