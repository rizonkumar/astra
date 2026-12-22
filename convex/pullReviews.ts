/**
 * Comments the agent drafts while it reviews a pull request. They stay here
 * until someone picks the ones to post to GitHub.
 */
import { ConvexError, v } from "convex/values";

import type { Doc, Id } from "./_generated/dataModel";
import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { requireActiveRun } from "./lib/checkpoints";
import {
  findProjectAccess,
  getLiveProject,
  getLiveThread,
  getProjectRole,
  roleAllows,
  validateInternalKey,
  verifyProjectAccess,
} from "./lib/guards";
import {
  MAX_PULL_COMMENT_CHARS,
  MAX_PULL_COMMENTS,
  POSTING_TTL_MS,
} from "./lib/pullReviews";
import { pullSnippetLine } from "./schema";

const commentsOf = (ctx: QueryCtx, conversationId: Id<"conversations">) =>
  ctx.db
    .query("pullComments")
    .withIndex("by_conversation", (q) => q.eq("conversationId", conversationId))
    .take(MAX_PULL_COMMENTS);

/** A review thread's comments, by the reply that drafted them. */
export const list = query({
  args: { conversationId: v.id("conversations") },
  handler: async (ctx, { conversationId }) => {
    const thread = await getLiveThread(ctx, conversationId);
    if (!thread?.review) return null;
    if (!(await findProjectAccess(ctx, thread.projectId, "view"))) return null;
    const byMessage: Record<string, Doc<"pullComments">[]> = {};
    for (const comment of await commentsOf(ctx, conversationId)) {
      (byMessage[comment.messageId] ??= []).push(comment);
    }
    return { review: thread.review, byMessage };
  },
});

/** The agent's `commentOnPull`. The same comment twice is kept once. */
export const add = mutation({
  args: {
    internalKey: v.string(),
    messageId: v.id("messages"),
    runId: v.string(),
    path: v.string(),
    line: v.number(),
    body: v.string(),
    headSha: v.string(),
    snippet: v.array(pullSnippetLine),
  },
  handler: async (ctx, { internalKey, messageId, runId, ...comment }) => {
    validateInternalKey(internalKey);
    const message = await ctx.db.get(messageId);
    if (!message) throw new ConvexError("This agent run was stopped.");
    await requireActiveRun(ctx, message.projectId, { messageId, runId });
    const existing = await commentsOf(ctx, message.conversationId);
    if (
      existing.some(
        ({ path, line, body }) =>
          path === comment.path &&
          line === comment.line &&
          body === comment.body,
      )
    ) {
      return;
    }
    if (existing.length >= MAX_PULL_COMMENTS) {
      throw new ConvexError("This thread has too many comments already.");
    }
    await ctx.db.insert("pullComments", {
      ...comment,
      projectId: message.projectId,
      conversationId: message.conversationId,
      messageId,
    });
  },
});

const isPosting = ({ postingAt }: Doc<"pullComments">) =>
  postingAt !== undefined && Date.now() - postingAt < POSTING_TTL_MS;

const getDraft = async (ctx: MutationCtx, id: Id<"pullComments">) => {
  const comment = await ctx.db.get(id);
  if (!comment) throw new ConvexError("This comment was removed");
  await verifyProjectAccess(ctx, comment.projectId, "edit");
  if (comment.postedAt !== undefined || isPosting(comment)) {
    throw new ConvexError("This comment was already posted");
  }
  return comment;
};

export const edit = mutation({
  args: { id: v.id("pullComments"), body: v.string() },
  handler: async (ctx, args) => {
    await getDraft(ctx, args.id);
    const body = args.body.trim();
    if (!body) throw new ConvexError("A comment can't be empty");
    if (body.length > MAX_PULL_COMMENT_CHARS) {
      throw new ConvexError("This comment is too long");
    }
    await ctx.db.patch(args.id, { body });
  },
});

export const remove = mutation({
  args: { id: v.id("pullComments") },
  handler: async (ctx, { id }) => {
    await getDraft(ctx, id);
    await ctx.db.delete(id);
  },
});

/**
 * Hands the picked drafts to the server to post, once: a second click finds
 * them taken. Returns them with the pull request they are about.
 */
export const claim = mutation({
  args: {
    internalKey: v.string(),
    userId: v.string(),
    conversationId: v.id("conversations"),
    ids: v.array(v.id("pullComments")),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const thread = await getLiveThread(ctx, args.conversationId);
    const project = thread && (await getLiveProject(ctx, thread.projectId));
    const role = project && (await getProjectRole(ctx, project, args.userId));
    if (!thread?.review || !roleAllows(role ?? null, "edit")) return null;

    const comments: Doc<"pullComments">[] = [];
    for (const id of new Set(args.ids)) {
      const comment = await ctx.db.get(id);
      if (
        comment?.conversationId !== args.conversationId ||
        comment.postedAt !== undefined ||
        isPosting(comment)
      ) {
        continue;
      }
      await ctx.db.patch(id, { postingAt: Date.now() });
      comments.push(comment);
    }
    return {
      review: thread.review,
      comments: comments.map(({ _id, path, line, body, headSha }) => ({
        _id,
        path,
        line,
        body,
        headSha,
      })),
    };
  },
});

/** How posting went: with the review's URL, or null to make them drafts again. */
export const settle = mutation({
  args: {
    internalKey: v.string(),
    ids: v.array(v.id("pullComments")),
    url: v.union(v.string(), v.null()),
  },
  handler: async (ctx, { internalKey, ids, url }) => {
    validateInternalKey(internalKey);
    for (const id of ids) {
      if (!(await ctx.db.get(id))) continue;
      await ctx.db.patch(id, {
        postingAt: undefined,
        ...(url !== null && { postedAt: Date.now(), url }),
      });
    }
  },
});
