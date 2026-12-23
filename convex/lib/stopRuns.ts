/** Stopping running replies: from Stop, a newer message, or a delete. */
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { sealRun } from "./checkpoints";
import { settleLive } from "./liveReplies";
import { recordMessageUsage } from "./usage";

/** Marks the running ones among `messages` cancelled; returns the runs. */
export const cancelProcessing = async (
  ctx: MutationCtx,
  messages: Doc<"messages">[],
) => {
  const processing = messages.filter((m) => m.status === "processing");
  const now = Date.now();
  await Promise.all(
    processing.map(async (m) =>
      ctx.db.patch(m._id, {
        ...(await settleLive(ctx, m._id)),
        status: "cancelled",
        completedAt: now,
      }),
    ),
  );
  for (const message of processing) {
    await sealRun(ctx, message._id);
    await recordMessageUsage(ctx, message, now);
  }
  const conversationIds = new Set(processing.map((m) => m.conversationId));
  await Promise.all(
    [...conversationIds].map((id) =>
      ctx.db.patch(id, { status: "cancelled", awaitingAnswer: undefined }),
    ),
  );
  // Commands the stopped runs left waiting would otherwise spin forever.
  for (const message of processing) {
    const commands = await ctx.db
      .query("commands")
      .withIndex("by_message", (q) => q.eq("messageId", message._id))
      .collect();
    await Promise.all(
      commands
        .filter((c) => c.status === "queued" || c.status === "running")
        .map((c) =>
          ctx.db.patch(c._id, { status: "timed_out", updatedAt: now }),
        ),
    );
  }
  return processing.map((m) => ({ messageId: m._id, runId: m.runId }));
};

export const getProcessingInProject = (
  ctx: QueryCtx,
  projectId: Id<"projects">,
) =>
  ctx.db
    .query("messages")
    .withIndex("by_project_status", (q) =>
      q.eq("projectId", projectId).eq("status", "processing"),
    )
    .collect();

/**
 * Replies still running in one thread. Threads run independently: a new
 * message only replaces its own thread's run, never another thread's.
 */
export const getProcessingInConversation = (
  ctx: QueryCtx,
  conversation: Pick<Doc<"conversations">, "_id">,
) =>
  ctx.db
    .query("messages")
    .withIndex("by_conversation_status", (q) =>
      q.eq("conversationId", conversation._id).eq("status", "processing"),
    )
    .collect();
