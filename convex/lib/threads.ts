/** Deleting threads, and keeping each one in the right people's lists. */
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { measureSoon } from "./accountLimits";
import { takeBatch } from "./batches";
import { getLiveProject, getProjectRole } from "./guards";
import { settleLive } from "./liveReplies";
import { removeThreadShare } from "./threadShares";
import { deleteCommands, deleteAttachments } from "./uploads";

/** Removes what someone who may no longer change a project had waiting. */
export const discardQueuedOf = async (
  ctx: MutationCtx,
  projectId: Id<"projects">,
  userId: string,
) => {
  const queued = await ctx.db
    .query("queuedMessages")
    .withIndex("by_project", (q) => q.eq("projectId", projectId))
    .collect();
  const theirs = queued.filter((item) => item.userId === userId);
  await Promise.all(theirs.map(({ _id }) => ctx.db.delete(_id)));
  await deleteAttachments(
    ctx,
    projectId,
    theirs.flatMap((item) => item.attachments ?? []),
  );
};

/**
 * Keeps restored messages from going out by themselves, long after they were
 * typed: each waits until its sender retries or removes it.
 */
export const holdRestored = async (
  ctx: MutationCtx,
  queued: Doc<"queuedMessages">[],
) => {
  await Promise.all(
    queued.map(({ _id }) =>
      ctx.db.patch(_id, {
        failed: true,
        error: "Not sent: it was deleted before its turn.",
      }),
    ),
  );
};

/** Threads one group action takes: more than anyone selects by hand. */
export const MAX_THREAD_GROUP = 500;

/** Threads looked at per step when a whole project changes. */
const LISTING_BATCH = 200;

const PROMPT_START_CHARS = 200;

/** What a thread keeps of its latest prompt, on one line, for thread lists. */
export const promptStart = (content: string) =>
  content
    .slice(0, PROMPT_START_CHARS * 5)
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, PROMPT_START_CHARS)
    // Half an emoji can't be stored.
    .replace(/[\uD800-\uDBFF]$/, "") || undefined;

/** Whose thread it is: who started it, or for old threads the project owner. */
export const starterOf = (
  thread: Doc<"conversations">,
  project: Doc<"projects">,
) => thread.startedBy ?? thread.ownerId ?? project.ownerId;

/**
 * Puts every thread of a project in, or out of, the list of whoever started
 * it, from the way things are now: a deleted thread or project is in no list,
 * and neither is a thread of someone who left the project.
 * Safe to run again at any time.
 */
export const syncThreadLists = async (
  ctx: MutationCtx,
  projectId: Id<"projects">,
  cursor: string | null = null,
) => {
  const project = await ctx.db.get(projectId);
  if (!project) return;
  const live = (await getLiveProject(ctx, projectId)) !== null;
  const roles = new Map<string, boolean>();
  const isIn = async (userId: string) => {
    const known = roles.get(userId);
    if (known !== undefined) return known;
    const found = (await getProjectRole(ctx, project, userId)) !== null;
    roles.set(userId, found);
    return found;
  };
  const { page, isDone, continueCursor } = await ctx.db
    .query("conversations")
    .withIndex("by_project", (q) => q.eq("projectId", projectId))
    .paginate({ cursor, numItems: LISTING_BATCH });
  for (const thread of page) {
    const starter = starterOf(thread, project);
    const ownerId =
      live && thread.deletedAt === undefined && (await isIn(starter))
        ? starter
        : undefined;
    if (thread.ownerId !== ownerId) {
      await ctx.db.patch(thread._id, { ownerId, startedBy: starter });
    }
  }
  if (!isDone) {
    await ctx.scheduler.runAfter(0, internal.trash.syncLists, {
      projectId,
      cursor: continueCursor,
    });
  }
};

/** Messages deleted per step: each has its commands' output and images too. */
const DELETE_BATCH = 25;

/**
 * Deletes a deleted thread for good, with its messages, their images,
 * commands and review checkpoints. A long thread takes several transactions,
 * the later ones in the background; its own row goes last.
 */
export const deleteThread = async (
  ctx: MutationCtx,
  conversation: Doc<"conversations">,
): Promise<void> => {
  const later = () =>
    ctx.scheduler.runAfter(0, internal.trash.removeThread, {
      id: conversation._id,
    });
  // Off everyone's "Recently deleted" at once, however long the rest takes.
  await ctx.db.patch(conversation._id, { deletedBy: undefined });
  await removeThreadShare(ctx, conversation._id);

  const checkpoints = await takeBatch(
    ctx.db
      .query("checkpoints")
      .withIndex("by_conversation", (q) =>
        q.eq("conversationId", conversation._id),
      ),
    200,
  );
  await Promise.all(
    checkpoints.batch.map((checkpoint) => ctx.db.delete(checkpoint._id)),
  );
  if (!checkpoints.done) return void (await later());

  const comments = await takeBatch(
    ctx.db
      .query("pullComments")
      .withIndex("by_conversation", (q) =>
        q.eq("conversationId", conversation._id),
      ),
    200,
  );
  await Promise.all(comments.batch.map(({ _id }) => ctx.db.delete(_id)));
  if (!comments.done) return void (await later());

  // Queued follow-ups go with the thread; their files with them.
  const queued = await ctx.db
    .query("queuedMessages")
    .withIndex("by_conversation", (q) =>
      q.eq("conversationId", conversation._id),
    )
    .collect();
  await Promise.all(queued.map(({ _id }) => ctx.db.delete(_id)));
  await deleteAttachments(
    ctx,
    conversation.projectId,
    queued.flatMap((item) => item.attachments ?? []),
  );

  const { batch: messages, done } = await takeBatch(
    ctx.db
      .query("messages")
      .withIndex("by_conversation", (q) =>
        q.eq("conversationId", conversation._id),
      ),
    DELETE_BATCH,
  );
  const commands = (
    await Promise.all(
      messages.map((message) =>
        ctx.db
          .query("commands")
          .withIndex("by_message", (q) => q.eq("messageId", message._id))
          .collect(),
      ),
    )
  ).flat();
  await Promise.all([
    ...messages.map((message) => ctx.db.delete(message._id)),
    ...messages.map((message) => settleLive(ctx, message._id)),
    deleteCommands(ctx, conversation.projectId, commands),
    deleteAttachments(
      ctx,
      conversation.projectId,
      messages.flatMap((message) => message.attachments ?? []),
    ),
  ]);
  if (!done) return void (await later());

  // The thread's branch goes with it (its rows in the background).
  if (conversation.branchId) {
    await ctx.db.patch(conversation.branchId, {
      status: "discarded",
      conversationId: undefined,
    });
    await ctx.scheduler.runAfter(0, internal.branches.purgeEntries, {
      branchId: conversation.branchId,
      remove: true,
    });
  }
  await ctx.db.delete(conversation._id);
  await measureSoon(ctx, conversation.projectId);
};
