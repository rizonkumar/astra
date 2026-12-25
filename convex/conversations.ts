import { paginationOptsValidator } from "convex/server";
import { ConvexError, v } from "convex/values";

import { parseModelRef } from "../src/lib/ai/model-ref";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  action,
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { takeText } from "./lib/accountLimits";
import { MAX_ATTACHMENTS } from "./lib/attachments";
import { sizeOf } from "./lib/batches";
import { recount, undoBranchRun } from "./lib/branches";
import { revertCheckpoints } from "./lib/checkpoints";
import { touchProject } from "./lib/files";
import { getLiveThread, verifyProjectAccess } from "./lib/guards";
import { getLive } from "./lib/liveReplies";
import { ensureFolder, resolvePath, splitPath } from "./lib/paths";
import {
  FLINT_RULES_PATH,
  RULES_PATHS,
  RULES_TEMPLATE,
  appendRememberedRule,
  capRules,
  hasRule,
  pickActiveRules,
} from "./lib/rules";
import { MAX_THREAD_GROUP, promptStart, starterOf } from "./lib/threads";
import { cancelProcessing, getProcessingInConversation } from "./lib/stopRuns";
import { cutText } from "./lib/text";
import {
  deleteCommands,
  deleteAttachments,
  getUpload,
  registerUpload,
  startUpload,
} from "./lib/uploads";
import { recordVersion } from "./lib/versions";

const MAX_TITLE_LENGTH = 80;
const MAX_PINNED = 20;
/** Of a group action: threads per transaction, and runs it may stop in one. */
const THREADS_PER_STEP = 25;
const RUNS_STOPPED_PER_STEP = 5;

const normalizeTitle = (title: string) => {
  const trimmed = title.trim();
  if (!trimmed) {
    throw new ConvexError("Title can't be empty");
  }
  return trimmed.length > MAX_TITLE_LENGTH
    ? `${cutText(trimmed, 0, MAX_TITLE_LENGTH - 1).trimEnd()}…`
    : trimmed;
};

/**
 * Loads a thread of a project the caller is in. Returns null when it no longer
 * exists (e.g. just deleted) so subscribed queries settle instead of throwing.
 */
const findThread = async (
  ctx: QueryCtx,
  conversationId: Id<"conversations">,
) => {
  const conversation = await getLiveThread(ctx, conversationId);
  if (!conversation) return null;
  await verifyProjectAccess(ctx, conversation.projectId, "view");
  return conversation;
};

/** The thread with the caller's access to its project, which must allow editing. */
const getEditableThread = async (
  ctx: QueryCtx,
  conversationId: Id<"conversations">,
) => {
  const conversation = await getLiveThread(ctx, conversationId);
  if (!conversation) throw new ConvexError("Thread not found");
  const access = await verifyProjectAccess(ctx, conversation.projectId, "edit");
  return { conversation, ...access };
};

/**
 * For what changes a thread in its starter's lists (its name, pin, archive)
 * or removes it: that is up to whoever started it, and the project's owner.
 */
const getManagedThread = async (
  ctx: QueryCtx,
  conversationId: Id<"conversations">,
) => {
  const thread = await getEditableThread(ctx, conversationId);
  const { conversation, project, role, userId } = thread;
  if (role !== "owner" && starterOf(conversation, project) !== userId) {
    throw new ConvexError(
      "Only whoever started this thread or the project's owner can do that",
    );
  }
  return thread;
};

/** Thread list row: the conversation without anything heavy. */
const toThread = (conversation: Doc<"conversations">) => ({
  _id: conversation._id,
  projectId: conversation.projectId,
  title: conversation.title,
  updatedAt: conversation.updatedAt,
  status: conversation.status ?? null,
  pinnedAt: conversation.pinnedAt ?? null,
  archivedAt: conversation.archivedAt ?? null,
  modelRef: conversation.modelRef ?? null,
  createdAt: conversation._creationTime,
  /** The start of it; null on threads last used before it was kept. */
  latestPrompt: conversation.latestPrompt ?? null,
  /** Who started it; null on old threads, which are the project owner's. */
  startedBy: conversation.startedBy ?? conversation.ownerId ?? null,
});

const emptyPage = { page: [], isDone: true, continueCursor: "" };

export const create = mutation({
  args: {
    projectId: v.id("projects"),
    title: v.string(),
    /** Run the thread on its own branch instead of the project's main files. */
    onBranch: v.optional(v.boolean()),
    /** MCP servers switched off in the composer before the thread existed. */
    mcpOff: v.optional(v.array(v.id("mcpServers"))),
    /** An issue of the project's GitHub repository to work on. */
    issueNumber: v.optional(v.number()),
    /** An open pull request of that repository to review. */
    reviewNumber: v.optional(v.number()),
    /** One of two threads that try the same task with different models. */
    comparison: v.optional(v.object({ id: v.string(), modelRef: v.string() })),
  },
  handler: async (ctx, args) => {
    const { userId, project } = await verifyProjectAccess(
      ctx,
      args.projectId,
      "edit",
    );
    const { git } = project;

    const { issueNumber, reviewNumber } = args;
    for (const number of [issueNumber, reviewNumber]) {
      if (number === undefined) continue;
      // Reading them takes the owner's GitHub account.
      if (project.ownerId !== userId) {
        throw new ConvexError(
          "Only the project's owner can start from an issue or pull request",
        );
      }
      if (!git) throw new ConvexError("This project isn't on GitHub");
      if (!Number.isInteger(number) || number < 1) {
        throw new ConvexError("Invalid number");
      }
    }

    const { comparison } = args;
    if (
      comparison &&
      (!/^[\w-]{8,64}$/.test(comparison.id) ||
        !parseModelRef(comparison.modelRef))
    ) {
      throw new ConvexError("Invalid comparison");
    }

    const mcpOff: Id<"mcpServers">[] = [];
    for (const serverId of new Set(args.mcpOff ?? [])) {
      const server = await ctx.db.get(serverId);
      if (server?.ownerId === userId) mcpOff.push(serverId);
    }

    return await ctx.db.insert("conversations", {
      projectId: args.projectId,
      ownerId: userId,
      title: normalizeTitle(args.title),
      updatedAt: Date.now(),
      // Two tries at one task would overwrite each other on main.
      ...((args.onBranch || comparison) && { onBranch: true }),
      ...(comparison && {
        comparisonId: comparison.id,
        modelRef: comparison.modelRef,
      }),
      ...(mcpOff.length > 0 && { mcpOff }),
      ...(git &&
        issueNumber !== undefined && {
          issue: {
            number: issueNumber,
            url: `https://github.com/${git.owner}/${git.repo}/issues/${issueNumber}`,
          },
        }),
      ...(git &&
        reviewNumber !== undefined && {
          review: {
            owner: git.owner,
            repo: git.repo,
            number: reviewNumber,
            url: `https://github.com/${git.owner}/${git.repo}/pull/${reviewNumber}`,
          },
        }),
    });
  },
});

export const getById = query({
  args: { id: v.id("conversations") },
  handler: async (ctx, args) => findThread(ctx, args.id),
});

/** A project's threads, most recently active first. */
export const listByProject = query({
  args: {
    projectId: v.id("projects"),
    /** Only threads the other people in the project started. */
    fromOthers: v.optional(v.boolean()),
    /** Leaves archived threads out. */
    unarchived: v.optional(v.boolean()),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    const { userId, project } = await verifyProjectAccess(
      ctx,
      args.projectId,
      "view",
    );

    const result = await ctx.db
      .query("conversations")
      .withIndex("by_project_updated", (q) => q.eq("projectId", args.projectId))
      .order("desc")
      .filter((q) => q.eq(q.field("deletedAt"), undefined))
      .filter((q) =>
        args.fromOthers ? q.neq(q.field("ownerId"), userId) : true,
      )
      .filter((q) =>
        args.unarchived ? q.eq(q.field("archivedAt"), undefined) : true,
      )
      .paginate(args.paginationOpts);
    const page = args.fromOthers
      ? result.page.filter((thread) => starterOf(thread, project) !== userId)
      : result.page;
    return { ...result, page: page.map(toThread) };
  },
});

/**
 * The signed-in user's threads across projects, most recent first. Threads
 * created before `ownerId` existed appear once they are next used.
 */
export const listMine = query({
  args: { paginationOpts: paginationOptsValidator },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return emptyPage;

    const result = await ctx.db
      .query("conversations")
      .withIndex("by_owner_updated", (q) => q.eq("ownerId", identity.subject))
      .order("desc")
      .paginate(args.paginationOpts);
    return { ...result, page: result.page.map(toThread) };
  },
});

/** Messages of a conversation, newest first (the client reverses pages). */
export const listMessages = query({
  args: {
    conversationId: v.id("conversations"),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    if (!(await findThread(ctx, args.conversationId))) {
      return emptyPage;
    }

    return await ctx.db
      .query("messages")
      .withIndex("by_conversation", (q) =>
        q.eq("conversationId", args.conversationId),
      )
      .order("desc")
      .paginate(args.paginationOpts);
  },
});

/**
 * What a running reply has streamed, which isn't on its message yet. Null
 * once it settled, and before it said anything; the message has the text then.
 * `retrying` is set while its model doesn't answer.
 */
export const liveReply = query({
  args: { messageId: v.id("messages") },
  handler: async (ctx, { messageId }) => {
    const message = await ctx.db.get(messageId);
    if (!message || !(await findThread(ctx, message.conversationId))) {
      return null;
    }
    const live = await getLive(ctx, messageId);
    return (
      live && {
        content: live.content,
        reasoning: live.reasoning,
        retrying: live.retrying,
      }
    );
  },
});

/**
 * The latest reply's state and token use, without its text: the client is
 * only sent a new result when one of these changes, not as the run goes on.
 */
export const latestReply = query({
  args: { conversationId: v.id("conversations") },
  handler: async (ctx, args) => {
    if (!(await findThread(ctx, args.conversationId))) return null;
    // The newest reply is at most one user message away from the end.
    const recent = await ctx.db
      .query("messages")
      .withIndex("by_conversation", (q) =>
        q.eq("conversationId", args.conversationId),
      )
      .order("desc")
      .take(2);
    const reply = recent.find((message) => message.role === "assistant");
    return reply
      ? {
          _id: reply._id,
          status: reply.status,
          usage: reply.usage,
          modelSwitch: reply.modelSwitch,
          // Without their reports, which nobody reads here.
          helpers: reply.helpers?.map(({ usage }) => ({ usage })),
        }
      : null;
  },
});

/** Replies scanned for the latest one with context numbers. */
const THREAD_CONTEXT_SCAN = 20;

/**
 * How full the thread's context window is, for the composer's meter: from
 * the latest assistant reply that recorded it, or null when none has (a new
 * thread, one compacted since, or replies from before it was recorded).
 */
export const threadContext = query({
  args: { conversationId: v.id("conversations") },
  handler: async (ctx, args) => {
    const conversation = await findThread(ctx, args.conversationId);
    if (!conversation) return null;
    const recent = await ctx.db
      .query("messages")
      .withIndex("by_conversation", (q) =>
        q.eq("conversationId", args.conversationId),
      )
      .order("desc")
      .take(THREAD_CONTEXT_SCAN);
    const reply = recent.find(
      (message) =>
        message.role === "assistant" &&
        message.contextTokens !== undefined &&
        message.contextLimit !== undefined,
    );
    // Compacted since that reply: its numbers no longer describe the thread.
    if (
      reply &&
      conversation.memory &&
      conversation.memory.throughTime >= reply._creationTime
    ) {
      return null;
    }
    return reply
      ? {
          used: reply.contextTokens!,
          limit: reply.contextLimit!,
          modelId: reply.modelId ?? null,
        }
      : null;
  },
});

/** Signed URLs for a message's images, keyed by storage id. */
export const attachmentUrls = query({
  args: { messageId: v.id("messages") },
  handler: async (ctx, args) => {
    const message = await ctx.db.get(args.messageId);
    if (!message?.attachments) return {};
    await verifyProjectAccess(ctx, message.projectId, "view");

    const entries = await Promise.all(
      message.attachments.map(
        async ({ storageId }) =>
          [storageId, await ctx.storage.getUrl(storageId)] as const,
      ),
    );
    return Object.fromEntries(entries);
  },
});

/**
 * Signed URLs for files in the caller's drafts: their own uploads to this
 * project that no message has used. Null for any other.
 */
export const draftAttachmentUrls = query({
  args: { projectId: v.id("projects"), storageIds: v.array(v.id("_storage")) },
  handler: async (ctx, args) => {
    const { userId } = await verifyProjectAccess(ctx, args.projectId, "edit");
    const entries = await Promise.all(
      args.storageIds.slice(0, MAX_ATTACHMENTS).map(async (storageId) => {
        const upload = await getUpload(ctx, storageId);
        const own =
          upload?.ownerId === userId &&
          upload.projectId === args.projectId &&
          !upload.consumed;
        return [
          storageId,
          own ? await ctx.storage.getUrl(storageId) : null,
        ] as const;
      }),
    );
    return Object.fromEntries(entries);
  },
});

/** Step 1 of an image attachment: a short-lived URL to POST the bytes to. */
export const generateAttachmentUploadUrl = mutation({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    return await startUpload(
      ctx,
      await verifyProjectAccess(ctx, args.projectId, "edit"),
    );
  },
});

/** Step 2 of an image attachment: binds the uploaded blob to its uploader and project. */
export const registerAttachment = mutation({
  args: { projectId: v.id("projects"), storageId: v.id("_storage") },
  handler: async (ctx, args) => {
    const { userId } = await verifyProjectAccess(ctx, args.projectId, "edit");
    await registerUpload(ctx, { userId, ...args });
  },
});

/** The same for a copy, which stays marked as the Figma frame it was. */
export const registerCopy = internalMutation({
  args: {
    projectId: v.id("projects"),
    storageId: v.id("_storage"),
    from: v.id("_storage"),
  },
  handler: async (ctx, { from, ...args }) => {
    const { userId } = await verifyProjectAccess(ctx, args.projectId, "edit");
    const source = await getUpload(ctx, from);
    const own =
      source?.ownerId === userId && source.projectId === args.projectId;
    await registerUpload(ctx, {
      userId,
      ...args,
      ...(own && source.figma && { figma: source.figma }),
    });
  },
});

/** Whether the caller uploaded this image to this project and hasn't sent it. */
export const ownsUpload = internalQuery({
  args: { projectId: v.id("projects"), storageId: v.id("_storage") },
  handler: async (ctx, args) => {
    const { userId } = await verifyProjectAccess(ctx, args.projectId, "edit");
    const upload = await getUpload(ctx, args.storageId);
    return (
      upload?.ownerId === userId &&
      upload.projectId === args.projectId &&
      !upload.consumed
    );
  },
});

/**
 * A second copy of an image attached in the composer, to send it in two
 * threads: each message owns its images, so deleting one keeps the other's.
 */
export const copyAttachment = action({
  args: { projectId: v.id("projects"), storageId: v.id("_storage") },
  handler: async (ctx, args): Promise<Id<"_storage">> => {
    const owned = await ctx.runQuery(internal.conversations.ownsUpload, args);
    const image = owned ? await ctx.storage.get(args.storageId) : null;
    if (!image) throw new ConvexError("Attach the image again.");
    const storageId = await ctx.storage.store(image);
    await ctx.runMutation(internal.conversations.registerCopy, {
      projectId: args.projectId,
      storageId,
      from: args.storageId,
    });
    return storageId;
  },
});

/** Rule files the agent will read on its next run, in prompt order. */
export const projectRules = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    await verifyProjectAccess(ctx, args.projectId, "view");

    const found = await Promise.all(
      RULES_PATHS.map(async (path) => {
        const file = await resolvePath(ctx, args.projectId, path);
        return file?.type === "file"
          ? { path, fileId: file._id, content: file.content ?? "" }
          : null;
      }),
    );
    const active = pickActiveRules(
      found.filter((rule): rule is NonNullable<typeof rule> => rule !== null),
    );
    // What the agent reads: the same cap and truncation note as the run.
    const capped = capRules(
      active.filter((rule) => rule.content.trim().length > 0),
    );
    return active.map((rule) => {
      const read = capped.find((entry) => entry.path === rule.path);
      return {
        path: rule.path,
        fileId: rule.fileId,
        /** Empty files are skipped by the agent. */
        content: read?.content ?? "",
        truncated: read?.truncated ?? false,
      };
    });
  },
});

/** Creates `.flint/rules.md` from a starter template; returns the existing file if present. */
export const createRulesFile = mutation({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    await verifyProjectAccess(ctx, args.projectId, "edit");

    const existing = await resolvePath(ctx, args.projectId, FLINT_RULES_PATH);
    if (existing) {
      if (existing.type !== "file") {
        throw new ConvexError(`"${FLINT_RULES_PATH}" is a folder`);
      }
      return existing._id;
    }

    const { parentPath, name } = splitPath(FLINT_RULES_PATH);
    const parentId = await ensureFolder(ctx, args.projectId, parentPath);
    const now = Date.now();
    const fileId = await ctx.db.insert("files", {
      projectId: args.projectId,
      parentId,
      name,
      type: "file",
      content: RULES_TEMPLATE,
      updatedAt: now,
    });
    await ctx.db.patch(args.projectId, { updatedAt: now });
    return fileId;
  },
});

/**
 * The user's answer to a rule the agent suggested keeping. Saving adds it to
 * `.flint/rules.md`; returns that file, or null when nothing was saved.
 */
export const answerRuleOffer = mutation({
  args: { messageId: v.id("messages"), save: v.boolean() },
  handler: async (ctx, args) => {
    const message = await ctx.db.get(args.messageId);
    if (!message) throw new ConvexError("Message not found");
    const { projectId, ruleOffer } = message;
    await verifyProjectAccess(ctx, projectId, "edit");
    // Answered already, e.g. in another tab.
    if (ruleOffer?.status !== "open") return null;

    await ctx.db.patch(message._id, {
      ruleOffer: { ...ruleOffer, status: args.save ? "saved" : "dismissed" },
    });
    if (!args.save) return null;

    const existing = await resolvePath(ctx, projectId, FLINT_RULES_PATH);
    if (existing && (existing.type !== "file" || existing.storageId)) {
      throw new ConvexError(`"${FLINT_RULES_PATH}" is not a text file`);
    }
    const current = existing?.content ?? "";
    if (existing && hasRule(current, ruleOffer.rule)) return existing._id;
    const content = appendRememberedRule(current, ruleOffer.rule);
    await takeText(ctx, projectId, content, current);
    const now = Date.now();
    if (existing) {
      await recordVersion(ctx, existing, content, "user");
      await ctx.db.patch(existing._id, { content, updatedAt: now });
      await touchProject(ctx, projectId, now);
      return existing._id;
    }
    const { parentPath, name } = splitPath(FLINT_RULES_PATH);
    const fileId = await ctx.db.insert("files", {
      projectId,
      parentId: await ensureFolder(ctx, projectId, parentPath),
      name,
      type: "file",
      content,
      updatedAt: now,
    });
    await touchProject(ctx, projectId, now);
    return fileId;
  },
});

export const rename = mutation({
  args: {
    id: v.id("conversations"),
    title: v.string(),
  },
  handler: async (ctx, args) => {
    await getManagedThread(ctx, args.id);
    await ctx.db.patch(args.id, { title: normalizeTitle(args.title) });
  },
});

/** Undoes a pin past what the list shows: the oldest would be out of reach. */
const assertPinsFit = async (
  ctx: MutationCtx,
  ownerId: Doc<"conversations">["ownerId"],
) => {
  if (ownerId === undefined) return;
  const pins = await ctx.db
    .query("conversations")
    .withIndex("by_owner_pinned", (q) =>
      q.eq("ownerId", ownerId).gt("pinnedAt", 0),
    )
    .take(MAX_PINNED + 1);
  if (pins.length > MAX_PINNED) {
    throw new ConvexError(
      `You can pin up to ${MAX_PINNED} threads. Unpin some first.`,
    );
  }
};

/** Pins a thread to the top of the sidebar, or unpins it. */
export const setPinned = mutation({
  args: { id: v.id("conversations"), pinned: v.boolean() },
  handler: async (ctx, args) => {
    const { conversation } = await getManagedThread(ctx, args.id);
    await ctx.db.patch(args.id, {
      pinnedAt: args.pinned ? Date.now() : undefined,
    });
    if (args.pinned) await assertPinsFit(ctx, conversation.ownerId);
  },
});

/** Archives a thread (hidden from the lists and the Board) or restores it. */
export const setArchived = mutation({
  args: { id: v.id("conversations"), archived: v.boolean() },
  handler: async (ctx, args) => {
    await getManagedThread(ctx, args.id);
    await ctx.db.patch(args.id, archiving(args.archived));
  },
});

const archiving = (archived: boolean) => ({
  archivedAt: archived ? Date.now() : undefined,
  // An archived thread leaves the pinned list too.
  ...(archived && { pinnedAt: undefined }),
});

/* ─────────────────────── Several threads at once ─────────────────────── */

/**
 * The next of `ids` a group action works on, and the `rest` the caller asks
 * for in another call. Threads deleted in the meantime are left out; one the
 * caller may not manage stops the whole call, which then changes nothing.
 */
const takeGroup = async (ctx: QueryCtx, all: Id<"conversations">[]) => {
  if (all.length > MAX_THREAD_GROUP) {
    throw new ConvexError(`Select up to ${MAX_THREAD_GROUP} threads at a time`);
  }
  const ids = [...new Set(all)];
  const threads = [];
  for (const id of ids.slice(0, THREADS_PER_STEP)) {
    if (!(await getLiveThread(ctx, id))) continue;
    threads.push(await getManagedThread(ctx, id));
  }
  return { threads, rest: ids.slice(THREADS_PER_STEP) };
};

const groupArgs = { ids: v.array(v.id("conversations")) };

/**
 * Pins several threads, the first of them on top, or unpins them. `changed`
 * are the ones that weren't already that way, for Undo.
 */
export const setManyPinned = mutation({
  args: { ...groupArgs, pinned: v.boolean() },
  handler: async (ctx, { ids, pinned }) => {
    const { threads, rest } = await takeGroup(ctx, ids);
    const changing = threads.filter(
      ({ conversation }) =>
        (conversation.pinnedAt !== undefined) !== pinned &&
        // Archived ones aren't in the pinned list.
        !(pinned && conversation.archivedAt !== undefined),
    );
    const now = Date.now();
    for (const [index, { conversation }] of changing.entries()) {
      await ctx.db.patch(conversation._id, {
        pinnedAt: pinned ? now - index : undefined,
      });
    }
    const owners = new Set(
      pinned ? changing.map(({ conversation }) => conversation.ownerId) : [],
    );
    for (const ownerId of owners) await assertPinsFit(ctx, ownerId);
    return {
      changed: changing.map(({ conversation }) => conversation._id),
      rest,
    };
  },
});

/**
 * Archives several threads or restores them. `unpinned` are the ones that
 * archiving took out of the pinned list, so that Undo can put them back.
 */
export const setManyArchived = mutation({
  args: { ...groupArgs, archived: v.boolean() },
  handler: async (ctx, { ids, archived }) => {
    const { threads, rest } = await takeGroup(ctx, ids);
    const changing = threads
      .map(({ conversation }) => conversation)
      .filter(({ archivedAt }) => (archivedAt !== undefined) !== archived);
    for (const { _id } of changing) {
      await ctx.db.patch(_id, archiving(archived));
    }
    return {
      changed: changing.map(({ _id }) => _id),
      unpinned: changing
        .filter(({ pinnedAt }) => archived && pinnedAt !== undefined)
        .sort((a, b) => b.pinnedAt! - a.pinnedAt!)
        .map(({ _id }) => _id),
      rest,
    };
  },
});

/** Moves several threads to Recently deleted, stopping the ones that run. */
export const removeMany = mutation({
  args: groupArgs,
  handler: async (ctx, { ids }) => {
    const { threads, rest } = await takeGroup(ctx, ids);
    const changed: Id<"conversations">[] = [];
    let stopped = 0;
    for (const [index, thread] of threads.entries()) {
      // Stopping a run reads its reply and its commands' output.
      if (stopped >= RUNS_STOPPED_PER_STEP) {
        const left = threads.slice(index).map((next) => next.conversation._id);
        return { changed, rest: [...left, ...rest] };
      }
      stopped += await moveToTrash(ctx, thread);
      changed.push(thread.conversation._id);
    }
    return { changed, rest };
  },
});

/**
 * Marks a thread settled (handled: out of Review, no attention badge) or
 * un-settles it. A later run un-settles it by itself; files are untouched.
 */
export const setSettled = mutation({
  args: { id: v.id("conversations"), settled: v.boolean() },
  handler: async (ctx, args) => {
    await getManagedThread(ctx, args.id);
    await ctx.db.patch(args.id, {
      settledAt: args.settled ? Date.now() : undefined,
    });
  },
});

/** The signed-in user's pinned threads, most recently pinned first. */
export const listPinned = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];
    const pinned = await ctx.db
      .query("conversations")
      .withIndex("by_owner_pinned", (q) =>
        q.eq("ownerId", identity.subject).gt("pinnedAt", 0),
      )
      .order("desc")
      .take(MAX_PINNED);
    return pinned.map(toThread);
  },
});

/** Resolves to how many runs it stopped. */
const moveToTrash = async (
  ctx: MutationCtx,
  {
    conversation,
    project,
    userId,
  }: Awaited<ReturnType<typeof getManagedThread>>,
) => {
  const running = await getProcessingInConversation(ctx, conversation);
  await cancelProcessing(ctx, running);
  await ctx.db.patch(conversation._id, {
    deletedAt: Date.now(),
    deletedBy: userId,
    ownerId: undefined,
    startedBy: starterOf(conversation, project),
  });
  return running.length;
};

/**
 * Moves a thread to Recently deleted, where it waits 30 days. Resolves to how
 * many runs it stopped.
 */
export const remove = mutation({
  args: { id: v.id("conversations") },
  handler: async (ctx, args): Promise<{ stopped: number }> => ({
    stopped: await moveToTrash(ctx, await getManagedThread(ctx, args.id)),
  }),
});

/** Bytes of messages, snapshots and output one step of `rewindTo` undoes. */
const REWIND_BYTES = 2 * 1024 * 1024;
const REWIND_MESSAGES = 50;

/**
 * "Go back to here": puts the project back the way it was before `messageId`
 * (a user message) was sent, by reverting every change the agent made from
 * that turn on, newest run first, then removes that message and everything
 * after it. The client refills the composer with the message's text.
 *
 * A long thread takes several calls: while this returns `done: false`, call
 * it again. Each call removes the newest messages with their changes, so
 * stopping in between leaves a shorter thread that still matches the files.
 */
export const rewindTo = mutation({
  args: { messageId: v.id("messages") },
  handler: async (ctx, args) => {
    const message = await ctx.db.get(args.messageId);
    if (!message || message.role !== "user") {
      throw new ConvexError("Message not found");
    }
    const { conversation } = await getEditableThread(
      ctx,
      message.conversationId,
    );
    const running = await ctx.db
      .query("messages")
      .withIndex("by_conversation_status", (q) =>
        q
          .eq("conversationId", conversation._id)
          .eq("status", "processing")
          .gte("_creationTime", message._creationTime),
      )
      .first();
    if (running) {
      throw new ConvexError(
        "The agent is still working. Stop it before editing an earlier message.",
      );
    }

    // A branch thread's runs changed its branch, not main: undo them there.
    const branch = conversation.branchId
      ? await ctx.db.get(conversation.branchId)
      : null;
    let reverted = false;
    let branchRestored = false;
    let bytes = 0;
    const removed: Doc<"messages">[] = [];
    const later = ctx.db
      .query("messages")
      .withIndex("by_conversation", (q) =>
        q
          .eq("conversationId", conversation._id)
          .gte("_creationTime", message._creationTime),
      )
      .order("desc");
    for await (const next of later) {
      removed.push(next);
      bytes += sizeOf(next);
      if (next.role === "assistant") {
        if (branch?.status === "open") {
          const undone = await undoBranchRun(ctx, branch, next._id);
          bytes += undone.bytes;
          branchRestored ||= undone.restored;
        }
        const checkpoints = await ctx.db
          .query("checkpoints")
          .withIndex("by_message", (q) => q.eq("messageId", next._id))
          .collect();
        const live = checkpoints.filter((c) => c.status !== "reverted");
        if (live.length > 0) {
          await revertCheckpoints(ctx, live);
          reverted = true;
        }
        await Promise.all(checkpoints.map((c) => ctx.db.delete(c._id)));
        const commands = await ctx.db
          .query("commands")
          .withIndex("by_message", (q) => q.eq("messageId", next._id))
          .collect();
        await deleteCommands(ctx, conversation.projectId, commands);
        const comments = await ctx.db
          .query("pullComments")
          .withIndex("by_message", (q) => q.eq("messageId", next._id))
          .collect();
        await Promise.all(comments.map(({ _id }) => ctx.db.delete(_id)));
        bytes += sizeOf(checkpoints) + sizeOf(commands);
      }
      if (removed.length >= REWIND_MESSAGES || bytes >= REWIND_BYTES) break;
    }

    await Promise.all([
      ...removed.map((m) => ctx.db.delete(m._id)),
      deleteAttachments(
        ctx,
        conversation.projectId,
        removed.flatMap((m) => m.attachments ?? []),
      ),
    ]);
    const oldest = removed[removed.length - 1]._creationTime;
    // The thread list shows the latest remaining reply's status.
    const previous = (role: Doc<"messages">["role"]) =>
      ctx.db
        .query("messages")
        .withIndex("by_conversation", (q) =>
          q.eq("conversationId", conversation._id).lt("_creationTime", oldest),
        )
        .order("desc")
        .filter((q) => q.eq(q.field("role"), role))
        .first();
    const [previousReply, previousPrompt] = await Promise.all([
      previous("assistant"),
      previous("user"),
    ]);
    await ctx.db.patch(conversation._id, {
      status: previousReply?.status,
      latestPrompt: previousPrompt
        ? promptStart(previousPrompt.content)
        : undefined,
      updatedAt: Date.now(),
      // A summary that covers a removed message would still mention it.
      ...(conversation.memory &&
        conversation.memory.throughTime >= oldest && { memory: undefined }),
    });
    if (reverted) await touchProject(ctx, conversation.projectId);
    if (branch && branchRestored) await recount(ctx, branch);

    return {
      done: removed.some((m) => m._id === message._id),
      content: message.content,
      mode: message.mode ?? "agent",
    };
  },
});
