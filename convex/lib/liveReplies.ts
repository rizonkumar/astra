/**
 * The part of a running reply that changes several times a second: its text as
 * it streams, and the run's heartbeat. It has a row of its own, so a save
 * sends only that row to whoever watches, not the thread's messages again.
 * `settleLive` moves the text onto the message when the run lets go of it.
 */
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { cutText } from "./text";

/** Reasoning is kept for the "Thought" preview, not as a transcript. */
const MAX_REASONING_CHARS = 24_000;

export const capReasoning = (text: string) =>
  cutText(text, 0, MAX_REASONING_CHARS);

export const getLive = (ctx: QueryCtx, messageId: Id<"messages">) =>
  ctx.db
    .query("liveReplies")
    .withIndex("by_message", (q) => q.eq("messageId", messageId))
    .unique();

/** Saves what a running reply has so far; no fields is a heartbeat. */
export const saveLive = async (
  ctx: MutationCtx,
  message: Doc<"messages">,
  fields: Partial<Pick<Doc<"liveReplies">, "content" | "reasoning">> & {
    /** The model that isn't answering right now. */
    retrying?: string;
  } = {},
) => {
  const live = await getLive(ctx, message._id);
  const { retrying, ...text } = fields;
  const now = Date.now();
  const next = {
    ...text,
    // Text is an answer. A second failure in a row keeps the first one's time.
    ...(Object.keys(text).length > 0 && { retrying: undefined }),
    ...(retrying && {
      retrying: {
        modelId: retrying,
        since: live?.retrying?.modelId === retrying ? live.retrying.since : now,
      },
    }),
    lastActivityAt: now,
  };
  if (live) await ctx.db.patch(live._id, next);
  else {
    await ctx.db.insert("liveReplies", {
      messageId: message._id,
      projectId: message.projectId,
      ...next,
    });
  }
};

/** A helper's `modelId` answers again; its text isn't shown anywhere. */
export const clearRetrying = async (
  ctx: MutationCtx,
  messageId: Id<"messages">,
  modelId: string,
) => {
  const live = await getLive(ctx, messageId);
  if (live?.retrying?.modelId === modelId) {
    await ctx.db.patch(live._id, { retrying: undefined });
  }
};

/**
 * Ends the live row and returns its text, to be written to the message in the
 * same mutation. Call it wherever a reply stops being the run's. Empty for a
 * reply that streamed nothing, or whose text is still on the message.
 */
export const settleLive = async (
  ctx: MutationCtx,
  messageId: Id<"messages">,
): Promise<Pick<Partial<Doc<"messages">>, "content" | "reasoning">> => {
  const live = await getLive(ctx, messageId);
  if (!live) return {};
  await ctx.db.delete(live._id);
  return {
    ...(live.content !== undefined && { content: live.content }),
    ...(live.reasoning !== undefined && { reasoning: live.reasoning }),
  };
};
