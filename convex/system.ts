/**
 * Functions for trusted server code (Next.js route handlers and Inngest
 * functions) that run without an end-user Clerk session. Every function
 * requires the shared internal key.
 *
 * File operations are path based ("src/app/page.tsx") because that is what
 * the coding agent reasons about. Errors the agent should see are thrown as
 * `ConvexError`s so their message survives production redaction. Writes made
 * by an agent run pass `run`: they are rejected once the run was stopped, and
 * every touched path is snapshotted into `checkpoints` before its first change.
 */
import { paginationOptsValidator } from "convex/server";
import { ConvexError, v, type Infer } from "convex/values";

import type { Doc, Id } from "./_generated/dataModel";
import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { assertProjectRoom, takeText } from "./lib/accountLimits";
import {
  requireActiveRun,
  sealRun,
  snapshotDeletion,
  snapshotPath,
  snapshotRename,
} from "./lib/checkpoints";
import {
  ATTACHMENT_SEND_TTL_MS,
  MAX_ATTACHMENTS,
  maxAttachmentBytes,
} from "./lib/attachments";
import { isSecretFile } from "../src/lib/secret-paths";
import {
  createBranchFolder,
  deleteBranchPath,
  isBranchFull,
  layerForListing,
  listEntries,
  readNode,
  renameBranchPath,
  requireOpenBranch,
  writeBranchFile,
  type BranchDoc,
} from "./lib/branches";
import { findChild } from "./lib/files";
import { trashTree } from "./lib/fileTrash";
import {
  getLiveProject,
  getLiveThread,
  getProjectRole,
  roleAllows,
  validateInternalKey,
} from "./lib/guards";
import {
  capReasoning,
  clearRetrying,
  saveLive,
  settleLive,
} from "./lib/liveReplies";
import { MAX_REMEMBERED_RULE_CHARS } from "./lib/rules";
import { MAX_THREAD_HISTORY, MAX_THREAD_SUMMARY_CHARS } from "./lib/runs";
import {
  cancelProcessing,
  getProcessingInConversation,
  getProcessingInProject,
} from "./lib/stopRuns";
import { claimFileUpload, getUpload, registerUpload } from "./lib/uploads";
import {
  createPathResolver,
  ensureFolder,
  fail,
  normalizePath,
  requirePath,
  resolvePath,
  splitPath,
} from "./lib/paths";
import { ensureThreadBranch, resolveWriteBranch } from "./lib/threadBranch";
import { promptStart } from "./lib/threads";
import { recordMessageUsage, recordRunUsage, UNKNOWN_MODEL } from "./lib/usage";
import { recordVersion } from "./lib/versions";
import {
  agentMode,
  agentQuestions,
  figmaFrame,
  helperRun,
  messageAttachment,
  messageContext,
  messageStatus,
  planProposal,
  replyNotice,
  runErrorCode,
  planStep,
  switchReason,
  tokenUsage,
  toolActivity,
} from "./schema";
import { reachMilestone } from "./lib/milestones";
import { notifyThread } from "./lib/push";
import { cutText } from "./lib/text";

const internalKey = v.string();

const MAX_PLAN_STEPS = 8;

const touchProject = (ctx: MutationCtx, projectId: Id<"projects">) =>
  ctx.db.patch(projectId, { updatedAt: Date.now() });

/** Marks the conversation active and records its latest reply's status. */
const touchConversation = (
  ctx: MutationCtx,
  conversationId: Id<"conversations">,
  status?: Infer<typeof messageStatus>,
) =>
  ctx.db.patch(conversationId, {
    updatedAt: Date.now(),
    // A new status means the reply moved on from any question it asked.
    ...(status && {
      status,
      awaitingAnswer: undefined,
      budgetReached: undefined,
    }),
  });

/* ────────────────────────────── Conversations ────────────────────────────── */

const roleOf = async (
  ctx: QueryCtx,
  project: Doc<"projects">,
  userId: string | undefined,
) => (userId ? await getProjectRole(ctx, project, userId) : null);

/** A thread, with what `userId` is in its project. */
export const getConversation = query({
  args: {
    internalKey,
    conversationId: v.id("conversations"),
    userId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    const conversation = await getLiveThread(ctx, args.conversationId);
    if (!conversation) return null;

    const project = await getLiveProject(ctx, conversation.projectId);
    if (!project) return null;

    return { conversation, role: await roleOf(ctx, project, args.userId) };
  },
});

/** The tries of a comparison are all started within this time. */
const COMPARISON_START_MS = 10 * 60_000;

/**
 * Whether a thread is still one of several tries at a task with different
 * models ("Try two models"); false once only one is left.
 */
export const isCompared = query({
  args: { internalKey, conversationId: v.id("conversations") },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    const thread = await getLiveThread(ctx, args.conversationId);
    const comparisonId = thread?.comparisonId;
    if (!comparisonId) return false;
    const tries = await ctx.db
      .query("conversations")
      .withIndex("by_comparison", (q) => q.eq("comparisonId", comparisonId))
      .take(4);
    const others = tries.filter(
      (other) =>
        other._id !== thread._id && other.projectId === thread.projectId,
    );
    // The first try starts, and can fail, before the second one is there.
    if (others.length === 0) {
      return Date.now() - thread._creationTime < COMPARISON_START_MS;
    }
    return others.some((other) => other.deletedAt === undefined);
  },
});

/** What `userId` is in a project; null when it isn't theirs to see. */
export const getRole = query({
  args: { internalKey, projectId: v.id("projects"), userId: v.string() },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const project = await getLiveProject(ctx, args.projectId);
    return project && (await getProjectRole(ctx, project, args.userId));
  },
});

export const renameConversation = mutation({
  args: {
    internalKey,
    conversationId: v.id("conversations"),
    title: v.string(),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const title = cutText(args.title.trim(), 0, 80);
    if (title) {
      await ctx.db.patch(args.conversationId, { title });
    }
  },
});

/** Creates a project, its first conversation and the opening exchange. */
export const createProjectForServer = mutation({
  args: {
    internalKey,
    ownerId: v.string(),
    name: v.string(),
    conversationTitle: v.string(),
    prompt: v.string(),
    /** A Figma frame the server just read and stored for this person. */
    design: v.optional(
      v.object({ figma: figmaFrame, files: v.array(messageAttachment) }),
    ),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    await assertProjectRoom(ctx, args.ownerId);
    await reachMilestone(ctx, args.ownerId, "projectAt");

    const now = Date.now();
    const projectId = await ctx.db.insert("projects", {
      name: args.name,
      ownerId: args.ownerId,
      updatedAt: now,
    });
    const conversationId = await ctx.db.insert("conversations", {
      projectId,
      ownerId: args.ownerId,
      title: args.conversationTitle,
      latestPrompt: promptStart(args.prompt),
      updatedAt: now,
      status: "processing",
    });
    const attachments: Infer<typeof messageAttachment>[] = [];
    if (args.design) {
      const { figma, files } = args.design;
      for (const { storageId, mimeType, name } of files) {
        const { size } = await registerUpload(ctx, {
          userId: args.ownerId,
          projectId,
          storageId,
          figma,
          consumed: true,
        });
        attachments.push({ storageId, mimeType, name, size, figma });
      }
    }
    await ctx.db.insert("messages", {
      conversationId,
      projectId,
      userId: args.ownerId,
      role: "user",
      content: args.prompt,
      mode: "agent",
      ...(attachments.length > 0 && { attachments }),
    });
    const runId = crypto.randomUUID();
    const assistantMessageId = await ctx.db.insert("messages", {
      conversationId,
      projectId,
      userId: args.ownerId,
      role: "assistant",
      content: "",
      status: "processing",
      runId,
      mode: "agent",
    });

    return { projectId, conversationId, assistantMessageId, runId };
  },
});

/* ──────────────────────────────── Messages ──────────────────────────────── */

/** A message, with its project's owner and what `userId` is in it. */
export const getMessage = query({
  args: {
    internalKey,
    messageId: v.id("messages"),
    userId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    const message = await ctx.db.get(args.messageId);
    if (!message) return null;

    const project = await getLiveProject(ctx, message.projectId);
    if (!project) return null;

    return {
      message,
      ownerId: project.ownerId,
      role: await roleOf(ctx, project, args.userId),
    };
  },
});

/**
 * Checks that every attachment is a fresh upload the sender
 * registered for this project and hasn't used yet, whose stored type and size
 * match the claim and the limits. Marks the uploads used; returns the
 * attachments with the stored values.
 */
export const verifyAttachments = async (
  ctx: MutationCtx,
  project: Doc<"projects">,
  userId: string,
  attachments: Infer<typeof messageAttachment>[],
) => {
  if (attachments.length > MAX_ATTACHMENTS) {
    throw new ConvexError(`Attach at most ${MAX_ATTACHMENTS} files`);
  }
  if (new Set(attachments.map((a) => a.storageId)).size < attachments.length) {
    throw new ConvexError("The same file is attached twice");
  }
  return await Promise.all(
    attachments.map(async (attachment) => {
      const [stored, upload] = await Promise.all([
        ctx.db.system.get(attachment.storageId),
        getUpload(ctx, attachment.storageId),
      ]);
      if (
        !stored ||
        !upload ||
        upload.ownerId !== userId ||
        upload.projectId !== project._id ||
        upload.consumed ||
        Date.now() - stored._creationTime > ATTACHMENT_SEND_TTL_MS ||
        stored.contentType !== attachment.mimeType ||
        stored.size > maxAttachmentBytes(attachment.mimeType)
      ) {
        throw new ConvexError(
          `"${attachment.name}" didn't upload correctly. Attach it again.`,
        );
      }
      if (isSecretFile(attachment.name)) {
        throw new ConvexError(
          `"${attachment.name}" may hold secrets, so it can't be attached.`,
        );
      }
      await ctx.db.patch(upload._id, { consumed: true });
      return {
        storageId: attachment.storageId,
        mimeType: attachment.mimeType,
        name: attachment.name,
        size: stored.size,
        ...(upload.figma && { figma: upload.figma }),
      };
    }),
  );
};

/** An earlier prompt that is sent again, edited, with some of its files. */
const reusedPrompt = v.object({
  messageId: v.id("messages"),
  storageIds: v.array(v.id("_storage")),
});

/**
 * Checks that a prompt is the sender's own, in the same project, and that the
 * files taken from it are its files. Both messages then show the same blobs.
 */
const reusePrompt = async (
  ctx: MutationCtx,
  project: Doc<"projects">,
  userId: string,
  { messageId, storageIds }: Infer<typeof reusedPrompt>,
) => {
  const source = await ctx.db.get(messageId);
  if (
    source?.role !== "user" ||
    source.projectId !== project._id ||
    (source.userId ?? project.ownerId) !== userId ||
    !(await getLiveThread(ctx, source.conversationId))
  ) {
    throw new ConvexError("The message you edited is no longer there.");
  }
  const files: Infer<typeof messageAttachment>[] = [];
  for (const storageId of new Set(storageIds)) {
    const file = source.attachments?.find((a) => a.storageId === storageId);
    if (!file) throw new ConvexError("That file isn't in this message.");
    const upload = await getUpload(ctx, storageId);
    if (upload?.projectId !== project._id) {
      throw new ConvexError(
        `"${file.name}" is no longer stored. Remove it to send this.`,
      );
    }
    await ctx.db.patch(upload._id, { copies: (upload.copies ?? 0) + 1 });
    files.push(file);
  }
  return { source, files };
};

/** Newest replies looked through for the copy of a plan. */
const PLAN_SEARCH = 100;

/** A fork's copy of the plan that the original of a prompt builds. */
const copyOfPlan = async (
  ctx: MutationCtx,
  conversationId: Id<"conversations">,
  planId: Id<"messages">,
) => {
  const plan = await ctx.db.get(planId);
  if (!plan) return undefined;
  if (plan.conversationId === conversationId) return plan._id;
  const sentAt = plan.sentAt ?? plan._creationTime;
  const newest = await ctx.db
    .query("messages")
    .withIndex("by_conversation", (q) => q.eq("conversationId", conversationId))
    .order("desc")
    .take(PLAN_SEARCH);
  return newest.find((m) => m.proposal && m.sentAt === sentAt)?._id;
};

/**
 * Saves a user message and its empty reply, cancelling what still runs in the
 * thread. A normal send and a queued one both go through here.
 */
export const beginExchange = async (
  ctx: MutationCtx,
  args: {
    conversationId: Id<"conversations">;
    userId?: string;
    content: string;
    mode: Infer<typeof agentMode>;
    context?: Infer<typeof messageContext>;
    attachments?: Infer<typeof messageAttachment>[];
    /** Files already verified for this sender (a queued message's). */
    verified?: Infer<typeof messageAttachment>[];
    buildsPlan?: Id<"messages">;
    /** The prompt this one is an edited version of. */
    reuse?: Infer<typeof reusedPrompt>;
  },
) => {
  const conversation = await getLiveThread(ctx, args.conversationId);
  if (!conversation) {
    throw new ConvexError("Thread not found");
  }
  const { projectId } = conversation;
  const project = await getLiveProject(ctx, projectId);
  if (!project) {
    throw new ConvexError("Project not found");
  }
  const userId = args.userId ?? project.ownerId;
  // Checked here too: they may have been removed since the request began.
  if (!roleAllows(await getProjectRole(ctx, project, userId), "edit")) {
    throw new ConvexError("You can view this project but not change it");
  }
  const added =
    args.verified ??
    (await verifyAttachments(ctx, project, userId, args.attachments ?? []));
  const reused =
    args.reuse && (await reusePrompt(ctx, project, userId, args.reuse));
  const attachments = [...(reused?.files ?? []), ...added];
  if (attachments.length > MAX_ATTACHMENTS) {
    throw new ConvexError(`Attach at most ${MAX_ATTACHMENTS} files`);
  }
  const buildsPlan =
    args.buildsPlan ??
    (reused?.source.buildsPlan &&
      (await copyOfPlan(ctx, args.conversationId, reused.source.buildsPlan)));
  if (buildsPlan) {
    const planned = await ctx.db.get(buildsPlan);
    if (planned?.conversationId !== args.conversationId || !planned.proposal) {
      throw new ConvexError("That plan isn't in this thread");
    }
  }

  const cancelledRuns = await cancelProcessing(
    ctx,
    await getProcessingInConversation(ctx, conversation),
  );
  const branchId = await ensureThreadBranch(
    ctx,
    conversation,
    userId,
    args.content,
  );

  await ctx.db.insert("messages", {
    conversationId: args.conversationId,
    projectId,
    userId,
    role: "user",
    content: args.content,
    mode: args.mode,
    context: args.context,
    ...(attachments.length > 0 && { attachments }),
    ...(buildsPlan && { buildsPlan }),
  });
  const runId = crypto.randomUUID();
  const assistantMessageId = await ctx.db.insert("messages", {
    conversationId: args.conversationId,
    projectId,
    userId,
    role: "assistant",
    content: "",
    status: "processing",
    runId,
    mode: args.mode,
  });
  await touchConversation(ctx, args.conversationId, "processing");

  await ctx.db.patch(args.conversationId, {
    latestPrompt: promptStart(args.content),
    // In nobody's list: from before threads had an owner, or whoever started
    // it left the project. It is now the sender's.
    ...(!conversation.ownerId && { ownerId: userId, startedBy: userId }),
  });

  return {
    assistantMessageId,
    projectId,
    cancelledRuns,
    runId,
    branchId,
  };
};

/**
 * Starts a new user → assistant exchange. Any reply still running in the
 * same thread is cancelled first (other threads keep running); its ids are returned so the caller can stop the
 * matching background runs.
 */
export const startExchange = mutation({
  args: {
    internalKey,
    conversationId: v.id("conversations"),
    /** Who sends it and whose keys the run uses; unset for the owner. */
    userId: v.optional(v.string()),
    content: v.string(),
    mode: agentMode,
    context: v.optional(messageContext),
    attachments: v.optional(v.array(messageAttachment)),
    /** A Plan-mode reply in this conversation whose plan the new run builds. */
    buildsPlan: v.optional(v.id("messages")),
    /** The sender's earlier prompt this is an edited version of. */
    reuse: v.optional(reusedPrompt),
  },
  handler: async (ctx, { internalKey, ...args }) => {
    validateInternalKey(internalKey);
    return await beginExchange(ctx, args);
  },
});

/** Resets a failed or cancelled assistant reply so it can be generated again. */
export const resetMessageForRetry = mutation({
  args: {
    internalKey,
    messageId: v.id("messages"),
    /** Who retries it, with their own keys. */
    userId: v.string(),
    /** Run the retry in another mode, e.g. Ask after a tool-call failure. */
    mode: v.optional(agentMode),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    const message = await ctx.db.get(args.messageId);
    if (!message || message.role !== "assistant") {
      throw new ConvexError("Message not found");
    }
    if (message.status === "processing") {
      throw new ConvexError("This reply is already running");
    }

    const conversation = await getLiveThread(ctx, message.conversationId);
    if (!conversation) throw new ConvexError("Thread not found");
    const cancelledRuns = await cancelProcessing(
      ctx,
      await getProcessingInConversation(ctx, conversation),
    );
    const project = await getLiveProject(ctx, message.projectId);
    if (!project) throw new ConvexError("Project not found");
    if (!roleAllows(await getProjectRole(ctx, project, args.userId), "edit")) {
      throw new ConvexError("You can view this project but not change it");
    }
    await ensureThreadBranch(ctx, conversation, args.userId, "");

    const runId = crypto.randomUUID();
    await settleLive(ctx, message._id);
    await ctx.db.patch(args.messageId, {
      userId: args.userId,
      content: "",
      status: "processing",
      error: undefined,
      errorCode: undefined,
      toolActivity: undefined,
      plan: undefined,
      modelId: undefined,
      usage: undefined,
      modelSwitch: undefined,
      helpers: undefined,
      reasoning: undefined,
      questions: undefined,
      proposal: undefined,
      ruleOffer: undefined,
      notice: undefined,
      contextTokens: undefined,
      contextLimit: undefined,
      startedAt: Date.now(),
      completedAt: undefined,
      lastActivityAt: undefined,
      ...(args.mode && { mode: args.mode }),
      runId,
    });
    await touchConversation(ctx, message.conversationId, "processing");

    return { cancelledRuns, runId };
  },
});

/** Signed URLs of message images, in order; null where the blob is gone. */
export const getAttachmentUrls = query({
  args: { internalKey, storageIds: v.array(v.id("_storage")) },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    return await Promise.all(
      args.storageIds.map((id) => ctx.storage.getUrl(id)),
    );
  },
});

/**
 * Messages before `beforeMessageId` (exclusive) in a conversation, oldest
 * first, capped at `limit`. Used as context for the agent.
 */
export const getRecentMessages = query({
  args: {
    internalKey,
    conversationId: v.id("conversations"),
    beforeMessageId: v.id("messages"),
    limit: v.number(),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    const anchor = await ctx.db.get(args.beforeMessageId);
    if (!anchor) return [];

    const messages = await ctx.db
      .query("messages")
      .withIndex("by_conversation", (q) =>
        q
          .eq("conversationId", args.conversationId)
          .lt("_creationTime", anchor._creationTime),
      )
      .order("desc")
      .take(args.limit);

    return messages.reverse();
  },
});

/**
 * What a run (or /compact, without `beforeMessageId`) knows of a thread: the
 * summary of its older messages and the messages after it, oldest first. A
 * retry of a reply the summary already covers gets no summary, since that
 * would tell it what happened later; `canCompact` is false for it.
 */
export const getThreadHistory = query({
  args: {
    internalKey,
    conversationId: v.id("conversations"),
    beforeMessageId: v.optional(v.id("messages")),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    const conversation = await ctx.db.get(args.conversationId);
    const anchor = args.beforeMessageId
      ? await ctx.db.get(args.beforeMessageId)
      : null;
    if (!conversation || (args.beforeMessageId && !anchor)) {
      return { summary: null, messages: [], canCompact: false };
    }
    const before = anchor?._creationTime ?? Number.POSITIVE_INFINITY;
    const { memory } = conversation;
    const covered = memory !== undefined && memory.throughTime >= before;
    const after = memory && !covered ? memory.throughTime : 0;

    const messages = await ctx.db
      .query("messages")
      .withIndex("by_conversation", (q) =>
        q
          .eq("conversationId", args.conversationId)
          .gt("_creationTime", after)
          .lt("_creationTime", before),
      )
      .order("desc")
      .take(MAX_THREAD_HISTORY);

    return {
      summary: covered ? null : (memory?.summary ?? null),
      // Reasoning is long and never sent back to a model.
      messages: messages
        .reverse()
        .map((message) => ({ ...message, reasoning: undefined })),
      canCompact: !covered,
    };
  },
});

/**
 * Saves the summary of a thread up to `throughMessageId`. Returns false, and
 * changes nothing, when that message is gone (the thread was rewound) or a
 * newer summary is already there.
 */
export const setThreadMemory = mutation({
  args: {
    internalKey,
    conversationId: v.id("conversations"),
    throughMessageId: v.id("messages"),
    summary: v.string(),
    /** For /compact, which has no run to add its tokens to. */
    usage: v.optional(tokenUsage),
    modelId: v.optional(v.string()),
    /** Whose keys /compact used. */
    userId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    const conversation = await ctx.db.get(args.conversationId);
    const through = await ctx.db.get(args.throughMessageId);
    if (!conversation || through?.conversationId !== conversation._id) {
      return false;
    }
    if (args.usage) {
      const project = await ctx.db.get(conversation.projectId);
      if (project) {
        await recordRunUsage(ctx, {
          ownerId: args.userId ?? project.ownerId,
          at: Date.now(),
          projectId: conversation.projectId,
          conversationId: conversation._id,
          messageId: through._id,
          modelId: args.modelId,
          ...args.usage,
        });
      }
    }
    if (
      conversation.memory &&
      conversation.memory.throughTime >= through._creationTime
    ) {
      return false;
    }
    await ctx.db.patch(conversation._id, {
      memory: {
        summary: cutText(args.summary, 0, MAX_THREAD_SUMMARY_CHARS),
        throughMessageId: through._id,
        throughTime: through._creationTime,
      },
    });
    return true;
  },
});

/**
 * Identifies the run writing to a reply. Optional only so runs started before
 * `runId` existed can still settle their (run-less) messages.
 */
const runArgs = { messageId: v.id("messages"), runId: v.optional(v.string()) };

/**
 * The reply if it is still processing for this run; null once it settled or
 * was reset for a retry by a newer run.
 */
const getRunningMessage = async (
  ctx: QueryCtx,
  args: { messageId: Id<"messages">; runId?: string },
) => {
  const message = await ctx.db.get(args.messageId);
  return message?.status === "processing" && message.runId === args.runId
    ? message
    : null;
};

/**
 * Updates a running reply. Returns `false` (and writes nothing) once the reply
 * is no longer processing for this run, e.g. after the user cancelled it.
 * Every call counts as a heartbeat, so a call with no fields keeps a run that
 * waits on a slow model from being marked interrupted. Text and heartbeats go
 * to the reply's live row; the message itself changes only for the rest.
 */
export const updateMessage = mutation({
  args: {
    internalKey,
    ...runArgs,
    content: v.optional(v.string()),
    modelId: v.optional(v.string()),
    reasoning: v.optional(v.string()),
    /** This model isn't answering and is asked again; any text ends it. */
    retrying: v.optional(v.string()),
    /** Stamps `startedAt` with the server time: the run began working. */
    started: v.optional(v.boolean()),
    /** The last model call's input + output tokens (see the schema). */
    contextTokens: v.optional(v.number()),
    /** The run's context window in tokens. */
    contextLimit: v.optional(v.number()),
    /** The run's usage so far, so a stopped run's spend still counts. */
    usage: v.optional(tokenUsage),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    const message = await getRunningMessage(ctx, args);
    if (!message) return false;

    await saveLive(ctx, message, {
      ...(args.content !== undefined && { content: args.content }),
      ...(args.reasoning !== undefined && {
        reasoning: capReasoning(args.reasoning),
      }),
      retrying: args.retrying,
    });
    const changes = {
      ...(args.modelId !== undefined && { modelId: args.modelId }),
      ...(args.started && { startedAt: Date.now() }),
      ...(args.contextTokens !== undefined && {
        contextTokens: args.contextTokens,
      }),
      ...(args.contextLimit !== undefined && {
        contextLimit: args.contextLimit,
      }),
      ...(args.usage && { usage: args.usage }),
    };
    if (Object.keys(changes).length > 0) {
      await ctx.db.patch(message._id, changes);
    }
    return true;
  },
});

/**
 * Hands a running reply to the backup model. What the first model used goes
 * into the rollups under its own name now, and `usage` starts again for the
 * backup, however the run ends. Returns false once the reply is no longer
 * this run's; a repeated call changes nothing.
 */
export const switchModel = mutation({
  args: {
    internalKey,
    ...runArgs,
    to: v.string(),
    reason: switchReason,
    /** What the first model used, when it used anything. */
    usage: v.optional(tokenUsage),
    /** The reply without what the failed call had streamed. */
    content: v.string(),
    reasoning: v.string(),
    contextLimit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    const message = await getRunningMessage(ctx, args);
    if (!message) return false;
    if (message.modelSwitch) return true;

    const now = Date.now();
    // What helpers used is counted once, when the reply settles.
    await recordMessageUsage(
      ctx,
      { ...message, usage: args.usage, helpers: undefined },
      now,
    );
    // `content` and `reasoning` stand in for what had streamed.
    await settleLive(ctx, message._id);
    await ctx.db.patch(message._id, {
      modelId: args.to,
      modelSwitch: {
        from: message.modelId ?? UNKNOWN_MODEL,
        to: args.to,
        reason: args.reason,
        ...(args.usage && { usage: args.usage }),
      },
      usage: undefined,
      content: args.content,
      reasoning: capReasoning(args.reasoning) || undefined,
      // The last call's count was the first model's.
      contextTokens: undefined,
      contextLimit: args.contextLimit,
      lastActivityAt: now,
    });
    return true;
  },
});

/** Settles a running reply as completed or failed. No-op if already settled or superseded. */
export const finishMessage = mutation({
  args: {
    internalKey,
    ...runArgs,
    status: v.union(v.literal("completed"), v.literal("failed")),
    content: v.optional(v.string()),
    error: v.optional(v.string()),
    errorCode: v.optional(runErrorCode),
    notice: v.optional(replyNotice),
    usage: v.optional(tokenUsage),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    const message = await getRunningMessage(ctx, args);
    if (!message) return false;

    const now = Date.now();
    await ctx.db.patch(args.messageId, {
      ...(await settleLive(ctx, message._id)),
      status: args.status,
      error: args.error,
      errorCode: args.status === "failed" ? args.errorCode : undefined,
      notice: args.status === "completed" ? args.notice : undefined,
      completedAt: now,
      ...(args.content !== undefined && { content: args.content }),
      ...(args.usage && { usage: args.usage }),
    });
    // Without a final count (the run crashed), what it saved so far stands.
    await recordMessageUsage(
      ctx,
      { ...message, usage: args.usage ?? message.usage },
      now,
    );
    await sealRun(ctx, message._id);
    await touchConversation(ctx, message.conversationId, args.status);
    const budget = args.status === "failed" && args.errorCode === "budget";
    if (budget) {
      await ctx.db.patch(message.conversationId, { budgetReached: true });
    }
    await notifyThread(ctx, message, budget ? "budget" : args.status);
    return true;
  },
});

export const appendToolActivity = mutation({
  args: {
    internalKey,
    ...runArgs,
    activity: toolActivity,
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    const message = await getRunningMessage(ctx, args);
    if (!message) return;

    await ctx.db.patch(args.messageId, {
      toolActivity: [...(message.toolActivity ?? []), args.activity],
      lastActivityAt: Date.now(),
    });
  },
});

/** A helper's result and error are for a glance; the agent gets the same text. */
const MAX_HELPER_TEXT = 8_000;
const MAX_HELPER_TITLE = 120;

/**
 * Adds a helper to a running reply. Returns false once the reply is no longer
 * this run's; a repeated call changes nothing.
 */
export const startHelper = mutation({
  args: {
    internalKey,
    ...runArgs,
    helperId: helperRun.fields.id,
    title: helperRun.fields.title,
    kind: helperRun.fields.kind,
    modelId: helperRun.fields.modelId,
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    const message = await getRunningMessage(ctx, args);
    if (!message) return false;
    const helpers = message.helpers ?? [];
    if (helpers.some((helper) => helper.id === args.helperId)) return true;

    const now = Date.now();
    await ctx.db.patch(message._id, {
      helpers: [
        ...helpers,
        {
          id: args.helperId,
          title: cutText(args.title, 0, MAX_HELPER_TITLE),
          kind: args.kind,
          status: "running",
          modelId: args.modelId,
          steps: 0,
          usage: [],
          startedAt: now,
        },
      ],
      lastActivityAt: now,
    });
    return true;
  },
});

/**
 * Updates a helper of a running reply; like `updateMessage` it is a heartbeat
 * too, and returns false once the run was stopped. `usage` is what the helper
 * used of `modelId` so far, not what to add, so a repeated call counts once.
 */
export const updateHelper = mutation({
  args: {
    internalKey,
    ...runArgs,
    helperId: helperRun.fields.id,
    modelId: v.optional(helperRun.fields.modelId),
    steps: v.optional(v.number()),
    usage: v.optional(helperRun.fields.usage.element),
    /** Its model is writing, after it may not have answered. */
    answered: v.optional(v.boolean()),
    /** Set when it is done. */
    status: v.optional(v.union(v.literal("completed"), v.literal("failed"))),
    result: v.optional(v.string()),
    error: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    const message = await getRunningMessage(ctx, args);
    if (!message) return false;

    const { usage, status } = args;
    if (args.answered || usage || status) {
      const helper = message.helpers?.find(({ id }) => id === args.helperId);
      if (helper) await clearRetrying(ctx, message._id, helper.modelId);
    }
    // Only a heartbeat, every few seconds while its model writes.
    if (
      args.modelId === undefined &&
      args.steps === undefined &&
      !usage &&
      !status
    ) {
      await saveLive(ctx, message);
      return true;
    }
    const now = Date.now();
    await ctx.db.patch(message._id, {
      helpers: message.helpers?.map((helper) => {
        if (helper.id !== args.helperId) return helper;
        const known = helper.usage.some(
          ({ modelId }) => modelId === usage?.modelId,
        );
        return {
          ...helper,
          ...(args.modelId !== undefined && { modelId: args.modelId }),
          ...(args.steps !== undefined && { steps: args.steps }),
          ...(usage && {
            usage: known
              ? helper.usage.map((part) =>
                  part.modelId === usage.modelId ? usage : part,
                )
              : [...helper.usage, usage],
          }),
          ...(status && {
            status,
            result: args.result && cutText(args.result, 0, MAX_HELPER_TEXT),
            error: args.error && cutText(args.error, 0, MAX_HELPER_TEXT),
            completedAt: helper.completedAt ?? now,
          }),
        };
      }),
      lastActivityAt: now,
    });
    return true;
  },
});

/** Replaces the running reply's plan checklist. */
export const setPlan = mutation({
  args: { internalKey, ...runArgs, plan: v.array(planStep) },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    if (args.plan.length > MAX_PLAN_STEPS) {
      fail(`A plan can have at most ${MAX_PLAN_STEPS} steps.`);
    }
    if (!(await getRunningMessage(ctx, args))) return false;

    await ctx.db.patch(args.messageId, {
      plan: args.plan.map((step) => ({
        title: cutText(step.title.trim(), 0, 120),
        status: step.status,
      })),
      lastActivityAt: Date.now(),
    });
    return true;
  },
});

/** Shows the agent's questions to the user; the run waits for the answers. */
export const setQuestions = mutation({
  args: {
    internalKey,
    ...runArgs,
    items: agentQuestions.fields.items,
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const message = await getRunningMessage(ctx, args);
    if (!message) return false;
    await ctx.db.patch(args.messageId, {
      questions: { items: args.items },
      lastActivityAt: Date.now(),
    });
    await ctx.db.patch(message.conversationId, {
      awaitingAnswer: true,
      updatedAt: Date.now(),
    });
    await notifyThread(ctx, message, "waiting");
    return true;
  },
});

/** Shows a Plan-mode reply's proposed plan; the latest call wins. */
export const setProposal = mutation({
  args: { internalKey, ...runArgs, proposal: planProposal },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    if (!(await getRunningMessage(ctx, args))) return false;
    await ctx.db.patch(args.messageId, {
      proposal: args.proposal,
      lastActivityAt: Date.now(),
    });
    return true;
  },
});

/** Asks the user whether to keep a rule; the latest call wins. */
export const setRuleOffer = mutation({
  args: { internalKey, ...runArgs, rule: v.string() },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    if (!(await getRunningMessage(ctx, args))) return false;
    await ctx.db.patch(args.messageId, {
      ruleOffer: {
        rule: cutText(args.rule, 0, MAX_REMEMBERED_RULE_CHARS),
        status: "open",
      },
      lastActivityAt: Date.now(),
    });
    return true;
  },
});

/**
 * Records the user's answers to a running reply's open questions. Returns
 * false when there is nothing waiting (already answered, stopped or settled).
 */
export const answerQuestions = mutation({
  args: {
    internalKey,
    messageId: v.id("messages"),
    answers: v.array(v.union(v.string(), v.null())),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const message = await ctx.db.get(args.messageId);
    const questions = message?.questions;
    if (
      !message ||
      message.status !== "processing" ||
      !questions ||
      questions.answers
    ) {
      return false;
    }
    const answers = questions.items.map((_, index) => {
      const answer = args.answers[index] ?? null;
      return answer && cutText(answer, 0, 500);
    });
    await ctx.db.patch(message._id, {
      questions: { ...questions, answers },
      lastActivityAt: Date.now(),
    });
    await ctx.db.patch(message.conversationId, { awaitingAnswer: undefined });
    return true;
  },
});

/**
 * Takes a running reply's questions away unanswered once the run stopped
 * waiting for them. They count as skipped. Returns the answers when they
 * came just in time.
 */
export const closeQuestions = mutation({
  args: { internalKey, ...runArgs },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const message = await getRunningMessage(ctx, args);
    const questions = message?.questions;
    if (!message || !questions) return null;
    if (questions.answers) return questions.answers;
    await ctx.db.patch(message._id, {
      questions: { ...questions, answers: questions.items.map(() => null) },
      lastActivityAt: Date.now(),
    });
    await ctx.db.patch(message.conversationId, { awaitingAnswer: undefined });
    return null;
  },
});

/** Cancels one running reply, a thread's, or every running reply in a project. */
export const cancelProcessingMessages = mutation({
  args: {
    internalKey,
    projectId: v.optional(v.id("projects")),
    conversationId: v.optional(v.id("conversations")),
    messageId: v.optional(v.id("messages")),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    if (args.conversationId) {
      const conversation = await ctx.db.get(args.conversationId);
      return conversation
        ? cancelProcessing(
            ctx,
            await getProcessingInConversation(ctx, conversation),
          )
        : [];
    }
    if (args.messageId) {
      const message = await ctx.db.get(args.messageId);
      return cancelProcessing(ctx, message ? [message] : []);
    }
    if (args.projectId) {
      return cancelProcessing(
        ctx,
        await getProcessingInProject(ctx, args.projectId),
      );
    }
    return [];
  },
});

/* ────────────────────────────────── Files ───────────────────────────────── */

const errorMessage = (error: unknown) => {
  if (error instanceof ConvexError) return String(error.data);
  return error instanceof Error ? error.message : "Unknown error";
};

const run = v.optional(
  v.object({ messageId: v.id("messages"), runId: v.string() }),
);

/** The thread's branch: reads and writes go through its layer instead of main. */
const branchArg = v.optional(v.id("branches"));

const fileOpArgs = {
  internalKey,
  projectId: v.id("projects"),
  run,
  branchId: branchArg,
};

/** The active run's reply for a write, or null for writes outside a run. */
const startWrite = async (
  ctx: MutationCtx,
  args: {
    internalKey: string;
    projectId: Id<"projects">;
    run?: Infer<typeof run>;
  },
) => {
  validateInternalKey(args.internalKey);
  return args.run
    ? await requireActiveRun(ctx, args.projectId, args.run)
    : null;
};

/** The branch a write goes to (null: main), checked against the run's thread. */
const writeBranch = (
  ctx: MutationCtx,
  args: { projectId: Id<"projects">; branchId?: Id<"branches"> },
  message: Doc<"messages"> | null,
): Promise<BranchDoc | null> =>
  resolveWriteBranch(ctx, args.projectId, args.branchId, message);

type RunMessage = Doc<"messages"> | null;

const writeNewFile = async (
  ctx: MutationCtx,
  projectId: Id<"projects">,
  rawPath: string,
  data: string | { storageId: Id<"_storage">; userId: string },
  message: RunMessage,
) => {
  const path = normalizePath(rawPath);
  if (await resolvePath(ctx, projectId, path)) {
    fail(`"${path}" already exists. Use updateFile to change it.`);
  }

  if (typeof data === "string") await takeText(ctx, projectId, data);
  else await claimFileUpload(ctx, data.userId, projectId, data.storageId);
  const { parentPath, name } = splitPath(path);
  const parentId = await ensureFolder(
    ctx,
    projectId,
    parentPath,
    message
      ? (folderPath) => snapshotPath(ctx, message, folderPath, "folder")
      : undefined,
  );
  if (message) await snapshotPath(ctx, message, path, "file");
  const fileId = await ctx.db.insert("files", {
    projectId,
    parentId,
    name,
    type: "file",
    ...(typeof data === "string"
      ? { content: data }
      : { storageId: data.storageId }),
    updatedAt: Date.now(),
  });
  if (message && typeof data === "string") {
    const created = await ctx.db.get(fileId);
    if (created) await recordVersion(ctx, created, data, "agent");
  }
  return path;
};

/** createFiles on a branch: refuses paths that already exist there. */
const writeNewBranchFile = async (
  ctx: MutationCtx,
  branch: BranchDoc,
  rawPath: string,
  content: string,
  message: RunMessage,
) => {
  const path = normalizePath(rawPath);
  if (await readNode(ctx, branch.projectId, branch._id, path)) {
    fail(`"${path}" already exists. Use updateFile to change it.`);
  }
  await writeBranchFile(ctx, branch, path, content, {
    agent: true,
    run: message?._id,
  });
  return path;
};

/** "src/app/page.tsx" for a file, by walking its parents. */
const pathOf = (ctx: QueryCtx, file: Doc<"files">) =>
  createPathResolver(ctx)(file);

/**
 * One page of the project's files and folders as metadata (no content), for
 * building the full path list. Page through with `continueCursor` until
 * `isDone`; bound pages with `maximumBytesRead` since docs carry content.
 */
export const listFileEntries = query({
  args: {
    internalKey,
    projectId: v.id("projects"),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    const { page, isDone, continueCursor } = await ctx.db
      .query("files")
      .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
      .paginate(args.paginationOpts);
    return {
      entries: page.map((file) => ({
        _id: file._id,
        parentId: file.parentId,
        name: file.name,
        type: file.type,
        binary: file.storageId !== undefined,
      })),
      isDone,
      continueCursor,
    };
  },
});

/**
 * A branch's changed paths, to lay over `listFileEntries` (main): rows of
 * kind "deleted" hide main's path, the others add or replace it.
 */
export const listBranchLayer = query({
  args: {
    internalKey,
    projectId: v.id("projects"),
    branchId: v.id("branches"),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    await requireOpenBranch(ctx, args.projectId, args.branchId);
    return await layerForListing(ctx, args.branchId);
  },
});

/** Size and type of a binary file's stored bytes, for a note instead of its contents. */
const binaryInfo = async (ctx: QueryCtx, storageId: Id<"_storage">) => {
  const stored = await ctx.db.system.get(storageId);
  const contentType = stored?.contentType ?? undefined;
  return {
    size: stored?.size ?? 0,
    contentType,
    // Images can go to a vision model as an image part.
    url: (await ctx.storage.getUrl(storageId)) ?? undefined,
  };
};

/**
 * Text files come back with `content`; binary files with `binary` (size and
 * type) instead, so callers can describe them rather than fail.
 */
export const readFiles = query({
  args: {
    internalKey,
    projectId: v.id("projects"),
    paths: v.array(v.string()),
    branchId: branchArg,
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    return await Promise.all(
      args.paths.map(async (rawPath) => {
        try {
          const path = normalizePath(rawPath);
          if (args.branchId) {
            const node = await readNode(
              ctx,
              args.projectId,
              args.branchId,
              path,
            );
            if (!node) {
              return fail(
                `"${path}" does not exist. Call listFiles to see the project.`,
              );
            }
            if (node.type !== "file") {
              return fail(`"${path}" is a folder, not a file`);
            }
            if (node.storageId) {
              return { path, binary: await binaryInfo(ctx, node.storageId) };
            }
            return { path, content: node.content ?? "" };
          }
          const file = await requirePath(ctx, args.projectId, path, "file");
          if (file.storageId) {
            return { path, binary: await binaryInfo(ctx, file.storageId) };
          }
          return { path, content: file.content ?? "" };
        } catch (error) {
          return { path: rawPath, error: errorMessage(error) };
        }
      }),
    );
  },
});

const SEARCH_MAX_FILES = 15;
const SEARCH_MAX_LINES_PER_FILE = 4;

/** Full-text search over file contents; returns matching lines per file. */
export const searchFiles = query({
  args: {
    internalKey,
    projectId: v.id("projects"),
    query: v.string(),
    branchId: branchArg,
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    const needle = args.query.trim();
    if (!needle) return [];

    const files = await ctx.db
      .query("files")
      .withSearchIndex("search_content", (q) =>
        q.search("content", needle).eq("projectId", args.projectId),
      )
      .take(SEARCH_MAX_FILES);

    const terms = needle.toLowerCase().split(/\s+/).filter(Boolean);
    const matchLines = (content: string) => {
      const matches: { line: number; text: string }[] = [];
      for (const [index, text] of content.split("\n").entries()) {
        const lower = text.toLowerCase();
        if (terms.some((term) => lower.includes(term))) {
          matches.push({ line: index + 1, text: cutText(text.trim(), 0, 200) });
          if (matches.length === SEARCH_MAX_LINES_PER_FILE) break;
        }
      }
      return matches;
    };
    const mainResults = await Promise.all(
      files.map(async (file) => ({
        path: await pathOf(ctx, file),
        matches: matchLines(file.content ?? ""),
      })),
    );
    if (!args.branchId) return mainResults;

    // On a branch: main's hits for paths it didn't change, then its own files.
    await requireOpenBranch(ctx, args.projectId, args.branchId);
    const layer = await listEntries(ctx, args.branchId);
    const changed = new Set(layer.map((row) => row.path));
    const branchResults = layer
      .filter((row) => row.kind === "file")
      .map((row) => ({
        path: row.path,
        matches: matchLines(row.content ?? ""),
      }))
      .filter((result) => result.matches.length > 0);
    return [
      ...branchResults,
      ...mainResults.filter((result) => !changed.has(result.path)),
    ].slice(0, SEARCH_MAX_FILES);
  },
});

export const createFile = mutation({
  args: { ...fileOpArgs, path: v.string(), content: v.string() },
  handler: async (ctx, args) => {
    const message = await startWrite(ctx, args);
    const branch = await writeBranch(ctx, args, message);
    if (branch) {
      return await writeNewBranchFile(
        ctx,
        branch,
        args.path,
        args.content,
        message,
      );
    }

    const path = await writeNewFile(
      ctx,
      args.projectId,
      args.path,
      args.content,
      message,
    );
    await touchProject(ctx, args.projectId);
    return path;
  },
});

/**
 * Saves a stored image as a new file of an agent run. Branches hold text
 * only, so it is refused there.
 */
export const createImageFile = mutation({
  args: { ...fileOpArgs, path: v.string(), storageId: v.id("_storage") },
  handler: async (ctx, args) => {
    const message = await startWrite(ctx, args);
    if (!message) return fail("Only a running agent can save images");
    if (await writeBranch(ctx, args, message)) {
      fail("Images can't be saved on a branch");
    }
    const project = await getLiveProject(ctx, args.projectId);
    if (!project) return fail("Project not found");
    const path = await writeNewFile(
      ctx,
      args.projectId,
      args.path,
      {
        storageId: args.storageId,
        userId: message.userId ?? project.ownerId,
      },
      message,
    );
    await touchProject(ctx, args.projectId);
    return path;
  },
});

/** Creates many files at once (missing folders included). Reports per file. */
export const createFiles = mutation({
  args: {
    ...fileOpArgs,
    files: v.array(v.object({ path: v.string(), content: v.string() })),
  },
  handler: async (ctx, args) => {
    const message = await startWrite(ctx, args);
    const branch = await writeBranch(ctx, args, message);

    const results: { path: string; error?: string }[] = [];

    for (const file of args.files) {
      try {
        const path = branch
          ? await writeNewBranchFile(
              ctx,
              branch,
              file.path,
              file.content,
              message,
            )
          : await writeNewFile(
              ctx,
              args.projectId,
              file.path,
              file.content,
              message,
            );
        results.push({ path });
      } catch (error) {
        if (isBranchFull(error)) throw error;
        results.push({ path: file.path, error: errorMessage(error) });
      }
    }

    if (!branch && results.some((result) => !result.error)) {
      await touchProject(ctx, args.projectId);
    }
    return results;
  },
});

/** Applies find/replace edits in order; each `find` must match exactly once. */
const applyEdits = (
  text: string,
  edits: { find: string; replace: string }[],
  path: string,
) => {
  let content = text;
  for (const [index, edit] of edits.entries()) {
    const matches = edit.find ? content.split(edit.find).length - 1 : 0;
    if (matches !== 1) {
      fail(
        `Edit ${index + 1}: "find" text matched ${matches} times in "${path}" (it must match exactly once). Re-read the file and include more surrounding lines.`,
      );
    }
    content = content.replace(edit.find, () => edit.replace);
  }
  return content;
};

/**
 * Replaces a file's content, or applies exact find/replace edits. Each `find`
 * must match exactly once so edits are never applied to the wrong place.
 */
export const updateFile = mutation({
  args: {
    ...fileOpArgs,
    path: v.string(),
    content: v.optional(v.string()),
    edits: v.optional(
      v.array(v.object({ find: v.string(), replace: v.string() })),
    ),
  },
  handler: async (ctx, args) => {
    const message = await startWrite(ctx, args);
    const branch = await writeBranch(ctx, args, message);

    const path = normalizePath(args.path);
    const node = branch
      ? await readNode(ctx, args.projectId, branch._id, path)
      : null;
    if (branch && !node) {
      fail(`"${path}" does not exist. Call listFiles to see the project.`);
    }
    if (node && node.type !== "file") {
      fail(`"${path}" is a ${node.type}, not a file`);
    }
    const file = branch
      ? null
      : await requirePath(ctx, args.projectId, path, "file");
    if (file?.storageId || node?.storageId) {
      fail(`"${path}" is a binary file and cannot be edited`);
    }

    let content = args.content;
    if (content === undefined) {
      if (!args.edits?.length) fail("Provide either content or edits");
      content = applyEdits(
        (node ? node.content : file?.content) ?? "",
        args.edits ?? [],
        path,
      );
    }

    if (branch) {
      await writeBranchFile(ctx, branch, path, content, {
        agent: message !== null,
        run: message?._id,
      });
      return { path, lines: content.split("\n").length };
    }
    if (!file) return fail(`"${path}" does not exist.`);
    await takeText(ctx, args.projectId, content, file.content);
    if (message) {
      await snapshotPath(ctx, message, path, "file");
      await recordVersion(ctx, file, content, "agent");
    }
    await ctx.db.patch(file._id, { content, updatedAt: Date.now() });
    await touchProject(ctx, args.projectId);
    return { path, lines: content.split("\n").length };
  },
});

export const createFolder = mutation({
  args: { ...fileOpArgs, path: v.string() },
  handler: async (ctx, args) => {
    const message = await startWrite(ctx, args);
    const branch = await writeBranch(ctx, args, message);

    const path = normalizePath(args.path);
    if (branch) {
      if (await readNode(ctx, args.projectId, branch._id, path)) {
        fail(`"${path}" already exists`);
      }
      await createBranchFolder(ctx, branch, path, message?._id);
      return path;
    }
    if (await resolvePath(ctx, args.projectId, path)) {
      fail(`"${path}" already exists`);
    }

    await ensureFolder(
      ctx,
      args.projectId,
      path,
      message
        ? (folderPath) => snapshotPath(ctx, message, folderPath, "folder")
        : undefined,
    );
    await touchProject(ctx, args.projectId);
    return path;
  },
});

/** Renames a file or folder in place (same parent folder). */
export const renameFile = mutation({
  args: { ...fileOpArgs, path: v.string(), newName: v.string() },
  handler: async (ctx, args) => {
    const message = await startWrite(ctx, args);
    const branch = await writeBranch(ctx, args, message);

    const path = normalizePath(args.path);
    const newName = args.newName.trim();
    if (
      !newName ||
      newName.includes("/") ||
      newName === "." ||
      newName === ".."
    ) {
      fail(`Invalid name "${args.newName}". Names cannot contain "/".`);
    }

    const { parentPath } = splitPath(path);
    const newPath = parentPath ? `${parentPath}/${newName}` : newName;
    if (branch) {
      if (newPath !== path) {
        await renameBranchPath(ctx, branch, path, newPath, message?._id);
      }
      return { from: path, to: newPath };
    }
    const file = await requirePath(ctx, args.projectId, path);
    if (
      newName !== file.name &&
      (await findChild(ctx, args.projectId, file.parentId, newName))
    ) {
      fail(`"${newPath}" already exists`);
    }

    if (message && newName !== file.name) {
      await snapshotRename(ctx, message, file, path, newPath);
    }
    await ctx.db.patch(file._id, { name: newName, updatedAt: Date.now() });
    await touchProject(ctx, args.projectId);
    return { from: path, to: newPath };
  },
});

/** Deletes files and folders (recursively, including stored binaries). */
export const deleteFiles = mutation({
  args: { ...fileOpArgs, paths: v.array(v.string()) },
  handler: async (ctx, args) => {
    const message = await startWrite(ctx, args);
    const branch = await writeBranch(ctx, args, message);

    const deleted: string[] = [];
    const results: { path: string; error?: string }[] = [];

    for (const rawPath of args.paths) {
      try {
        const path = normalizePath(rawPath);
        const insideDeleted = deleted.some(
          (done) => path === done || path.startsWith(`${done}/`),
        );
        if (!insideDeleted && branch) {
          await deleteBranchPath(ctx, branch, path, message?._id);
          deleted.push(path);
        } else if (!insideDeleted) {
          const file = await requirePath(ctx, args.projectId, path);
          if (message) await snapshotDeletion(ctx, message, file, path);
          await trashTree(ctx, file, message?.userId, message?._id);
          deleted.push(path);
        }
        results.push({ path });
      } catch (error) {
        if (isBranchFull(error)) throw error;
        results.push({ path: rawPath, error: errorMessage(error) });
      }
    }

    if (!branch && deleted.length > 0) {
      await touchProject(ctx, args.projectId);
    }
    return results;
  },
});
