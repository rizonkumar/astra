/**
 * Public, read-only pages of single threads. A page is a snapshot: what the
 * thread held when its owner made or last updated the link. Nothing said
 * later gets on it by itself.
 *
 * The Next.js server makes the snapshot (`src/features/sharing/server`): it
 * can decrypt the project's environment variables, which it needs to take
 * their values out. It reads the thread with the `source…` queries, and saves
 * the result with `begin`, `addPart` and `finish`. The public queries only
 * read those saved rows, never the thread itself.
 *
 * As with a project's link, only the project's owner can share, and the link
 * stops working as soon as the thread or project is deleted.
 */
import { paginationOptsValidator } from "convex/server";
import { ConvexError, v } from "convex/values";

import { isSecretFile, isSecretPath } from "../src/lib/secret-paths";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  internalMutation,
  mutation,
  query,
  type QueryCtx,
} from "./_generated/server";
import { shownAttachments } from "./lib/attachments";
import { sizeOf, takeBatch } from "./lib/batches";
import {
  findProjectAccess,
  getLiveProject,
  getLiveThread,
  getProjectRole,
  validateInternalKey,
  verifyProjectAccess,
} from "./lib/guards";
import {
  findThreadShare,
  removeThreadShare,
  sharedDiff,
  sharedTurn,
} from "./lib/threadShares";
import { generateToken, isToken } from "./lib/tokens";
import { sharedFolders, type Folders } from "./sharing";

const PAGE_BYTES = 4 * 1024 * 1024;
const MESSAGES_PER_PAGE = 100;
const ROWS_PER_PAGE = 200;
/** Saved versions of a file with secrets that are searched for old values. */
const SECRET_VERSIONS = 20;
/** Bytes of those versions read per call, on top of the page of files. */
const VERSIONS_BYTES = 8 * 1024 * 1024;
/** A snapshot that wasn't finished by then never will be. */
const ABANDONED_MS = 60 * 60_000;
const PURGE_BATCH = 200;

/** Of every function only the Next.js server may call. */
const serverArgs = {
  internalKey: v.string(),
  userId: v.string(),
  conversationId: v.id("conversations"),
};

/* ───────────────────────────────── Owner ────────────────────────────────── */

/**
 * The thread's public link, for the share dialog. Null when the thread is
 * gone or the caller may not share it.
 */
export const getStatus = query({
  args: { conversationId: v.id("conversations") },
  handler: async (ctx, { conversationId }) => {
    const thread = await getLiveThread(ctx, conversationId);
    if (!thread || !(await findProjectAccess(ctx, thread.projectId, "own"))) {
      return null;
    }
    const share = await findThreadShare(ctx, conversationId);
    if (!share?.token) return { link: null };
    return {
      link: {
        token: share.token,
        publishedAt: share.publishedAt,
        truncated: share.truncated,
        /** The thread went on, or was cut back, since. */
        outdated: thread.updatedAt > share.publishedAt,
      },
    };
  },
});

/** Turns the link off for good; sharing again makes a new one. */
export const disable = mutation({
  args: { conversationId: v.id("conversations") },
  handler: async (ctx, { conversationId }) => {
    const thread = await getLiveThread(ctx, conversationId);
    if (!thread) throw new ConvexError("This thread was deleted");
    await verifyProjectAccess(ctx, thread.projectId);
    await removeThreadShare(ctx, conversationId);
  },
});

/* ──────────────────────────────── Visitors ──────────────────────────────── */

const findShared = async (ctx: QueryCtx, token: string) => {
  if (!isToken(token)) return null;
  const share = await ctx.db
    .query("threadShares")
    .withIndex("by_token", (q) => q.eq("token", token))
    .unique();
  if (!share) return null;
  const live =
    (await getLiveThread(ctx, share.conversationId)) &&
    (await getLiveProject(ctx, share.projectId));
  return live ? share : null;
};

/** Public: what the page's header shows, or null when the link is off. */
export const getShared = query({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    const share = await findShared(ctx, token);
    return (
      share && {
        title: share.title,
        publishedAt: share.publishedAt,
        truncated: share.truncated,
        version: share.version,
      }
    );
  },
});

const NO_TURNS = { page: [], isDone: true, continueCursor: "" };

/**
 * Public: the turns of the snapshot, oldest first. `version` is the one from
 * `getShared`: after an update the pages of the old one end.
 */
export const listTurns = query({
  args: {
    token: v.string(),
    version: v.number(),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, { token, version, paginationOpts }) => {
    const share = await findShared(ctx, token);
    if (!share || share.version !== version) return NO_TURNS;
    const result = await ctx.db
      .query("sharedTurns")
      .withIndex("by_share", (q) =>
        q.eq("shareId", share._id).eq("version", version),
      )
      .paginate({ ...paginationOpts, maximumBytesRead: PAGE_BYTES });
    return {
      ...result,
      page: result.page.map(({ order, turn }) => ({ order, turn })),
    };
  },
});

/** Public: one changed file of a turn, or null when there is none to show. */
export const getDiff = query({
  args: {
    token: v.string(),
    version: v.number(),
    order: v.number(),
    path: v.string(),
  },
  handler: async (ctx, { token, version, order, path }) => {
    const share = await findShared(ctx, token);
    if (!share || share.version !== version) return null;
    const diff = await ctx.db
      .query("sharedDiffs")
      .withIndex("by_share", (q) =>
        q
          .eq("shareId", share._id)
          .eq("version", version)
          .eq("order", order)
          .eq("path", path),
      )
      .first();
    return diff && { hunks: diff.hunks, hiddenLines: diff.hiddenLines };
  },
});

/* ─────────────────────── Reading the thread (server) ─────────────────────── */

/** The thread and its project, only for the project's owner. */
const requireSource = async (
  ctx: QueryCtx,
  args: { userId: string; conversationId: Id<"conversations"> },
) => {
  const thread = await getLiveThread(ctx, args.conversationId);
  const project = thread && (await getLiveProject(ctx, thread.projectId));
  if (!thread || project?.ownerId !== args.userId) {
    throw new ConvexError("Thread not found");
  }
  return { thread, project };
};

/** What the snapshot starts from. Names are only for taking them out. */
export const source = query({
  args: serverArgs,
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const { thread, project } = await requireSource(ctx, args);
    const members = await ctx.db
      .query("projectMembers")
      .withIndex("by_project_user", (q) => q.eq("projectId", project._id))
      .collect();
    const branch = thread.branchId ? await ctx.db.get(thread.branchId) : null;
    const servers = await Promise.all(
      [...new Set([args.userId, ...members.map(({ userId }) => userId)])].map(
        (ownerId) =>
          ctx.db
            .query("mcpServers")
            .withIndex("by_owner", (q) => q.eq("ownerId", ownerId))
            .collect(),
      ),
    );
    return {
      projectId: project._id,
      title: thread.title,
      people: [
        { userId: project.ownerId, name: project.ownerName },
        ...members.map(({ userId, name }) => ({ userId, name })),
      ],
      /** Their addresses and headers can hold keys. */
      mcpServers: servers
        .flat()
        .map(({ url, encryptedHeaders }) => ({ url, encryptedHeaders })),
      branchId: branch?.status === "open" ? branch._id : null,
    };
  },
});

/** The fields of a message a snapshot is made from, before redaction. */
const toSourceMessage = (message: Doc<"messages">) => ({
  id: message._id,
  at: message._creationTime,
  completedAt: message.completedAt ?? null,
  userId: message.userId ?? null,
  role: message.role,
  content: message.content,
  status: message.status ?? null,
  errorCode: message.errorCode ?? null,
  error: message.error ?? null,
  modelId: message.modelId ?? null,
  switched: message.modelSwitch !== undefined,
  attachments: shownAttachments(message.attachments ?? []).length,
  plan: message.plan ?? [],
  proposal: message.proposal ?? null,
  // What a helper did stays private: only its title and state are shared.
  work: (message.toolActivity ?? [])
    .filter((item) => item.helperId === undefined)
    .map((item) => ({
      tool: item.tool,
      summary: item.summary,
      failed: item.status === "error",
      paths: item.paths ?? null,
      mcpTool: item.mcp?.tool ?? null,
    })),
  helpers: (message.helpers ?? []).map(({ title, status }) => ({
    title,
    status,
  })),
});

const readMessages = async (
  ctx: QueryCtx,
  {
    conversationId,
    after,
  }: { conversationId: Id<"conversations">; after: number },
) => {
  const { batch, done } = await takeBatch(
    ctx.db
      .query("messages")
      .withIndex("by_conversation", (q) =>
        q.eq("conversationId", conversationId).gt("_creationTime", after),
      ),
    MESSAGES_PER_PAGE,
    PAGE_BYTES,
  );
  return {
    messages: batch.map(toSourceMessage),
    next: done ? null : batch[batch.length - 1]._creationTime,
  };
};

/** The thread's messages, oldest first; `next` is where to go on. */
export const sourceMessages = query({
  args: { ...serverArgs, after: v.number() },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    await requireSource(ctx, args);
    return readMessages(ctx, args);
  },
});

/* ─────────────────── A copy for someone in the project ─────────────────── */

/** The thread and its project, for anyone who may open it. */
const requireReadable = async (
  ctx: QueryCtx,
  args: { userId: string; conversationId: Id<"conversations"> },
) => {
  const thread = await getLiveThread(ctx, args.conversationId);
  const project = thread && (await getLiveProject(ctx, thread.projectId));
  if (!project || !(await getProjectRole(ctx, project, args.userId))) {
    throw new ConvexError("Thread not found");
  }
  return { thread, project };
};

/** What a Markdown copy starts from; people's names go over their messages. */
export const readable = query({
  args: serverArgs,
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const { thread, project } = await requireReadable(ctx, args);
    const members = await ctx.db
      .query("projectMembers")
      .withIndex("by_project_user", (q) => q.eq("projectId", project._id))
      .collect();
    return {
      title: thread.title,
      ownerId: project.ownerId,
      people: [
        { userId: project.ownerId, name: project.ownerName },
        ...members.map(({ userId, name }) => ({ userId, name })),
      ],
    };
  },
});

/** Like `sourceMessages`, for anyone who may open the thread. */
export const readableMessages = query({
  args: { ...serverArgs, after: v.number() },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    await requireReadable(ctx, args);
    return readMessages(ctx, args);
  },
});

/**
 * The files the thread's replies changed on main. `after` is undefined for a
 * file that wasn't kept as the reply left it: what it holds now may be newer.
 */
export const sourceChanges = query({
  args: { ...serverArgs, after: v.number() },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    await requireSource(ctx, args);
    const { batch, done } = await takeBatch(
      ctx.db
        .query("checkpoints")
        .withIndex("by_conversation", (q) =>
          q
            .eq("conversationId", args.conversationId)
            .gt("_creationTime", args.after),
        ),
      ROWS_PER_PAGE,
      PAGE_BYTES,
    );
    return {
      changes: batch
        .filter((row) => !row.isFolder && row.status !== "reverted")
        .map((row) => ({
          messageId: row.messageId,
          path: row.path,
          before: row.existedBefore ? (row.before ?? "") : null,
          after: row.finalContent,
        })),
      next: done ? null : batch[batch.length - 1]._creationTime,
    };
  },
});

/** What a run found when it first changed a path of the thread's branch. */
export const sourceBranchUndo = query({
  args: {
    ...serverArgs,
    branchId: v.id("branches"),
    cursor: v.union(v.string(), v.null()),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const { thread } = await requireSource(ctx, args);
    const branch =
      thread.branchId === args.branchId
        ? await ctx.db.get(args.branchId)
        : null;
    if (!branch) return { rows: [], next: null };
    const { page, isDone, continueCursor } = await ctx.db
      .query("branchUndo")
      .withIndex("by_branch", (q) =>
        q.eq("branchId", branch._id).gte("_creationTime", branch.baseAt),
      )
      .paginate({
        cursor: args.cursor,
        numItems: ROWS_PER_PAGE,
        maximumBytesRead: PAGE_BYTES,
      });
    return {
      rows: page.map(({ messageId, path, prev }) => ({
        messageId,
        path,
        prev: prev && {
          kind: prev.kind,
          content: prev.content,
          agentContent: prev.agentContent,
          baseExisted: prev.baseExisted,
          baseContent: prev.baseContent,
        },
      })),
      next: isDone ? null : continueCursor,
    };
  },
});

/** The paths of the thread's branch as they are. */
export const sourceBranchFiles = query({
  args: {
    ...serverArgs,
    branchId: v.id("branches"),
    cursor: v.union(v.string(), v.null()),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const { thread } = await requireSource(ctx, args);
    if (thread.branchId !== args.branchId) return { rows: [], next: null };
    const { page, isDone, continueCursor } = await ctx.db
      .query("branchFiles")
      .withIndex("by_branch_path", (q) => q.eq("branchId", args.branchId))
      .paginate({
        cursor: args.cursor,
        numItems: ROWS_PER_PAGE,
        maximumBytesRead: PAGE_BYTES,
      });
    return {
      rows: page.map((row) => ({
        path: row.path,
        kind: row.kind,
        content: row.content,
        agentContent: row.agentContent,
        baseExisted: row.baseExisted,
        baseContent: row.baseContent,
      })),
      next: isDone ? null : continueCursor,
    };
  },
});

/**
 * The text of the project's files that may hold secrets, deleted ones and
 * earlier versions too, so that their values can be found elsewhere.
 */
export const sourceSecrets = query({
  args: {
    ...serverArgs,
    of: v.union(v.literal("files"), v.literal("trash")),
    cursor: v.union(v.string(), v.null()),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const { project } = await requireSource(ctx, args);
    const options = {
      numItems: ROWS_PER_PAGE,
      maximumBytesRead: PAGE_BYTES,
    };
    const secrets: { name: string; texts: string[] }[] = [];
    if (args.of === "trash") {
      const { page, isDone, continueCursor } = await ctx.db
        .query("trashedFiles")
        .withIndex("by_project", (q) => q.eq("projectId", project._id))
        .paginate({ ...options, cursor: args.cursor });
      for (const { path, name, content } of page) {
        if (content && isSecretPath(path)) {
          secrets.push({ name, texts: [content] });
        }
      }
      return { secrets, next: isDone ? null : continueCursor };
    }
    // "<file>:<cursor>": the page after `cursor`, from after `file` if the last
    // call had read enough there.
    const [lastFile, ...rest] = (args.cursor ?? ":").split(":");
    const cursor = rest.join(":") || null;
    const { page, isDone, continueCursor } = await ctx.db
      .query("files")
      .withIndex("by_project", (q) => q.eq("projectId", project._id))
      .paginate({ ...options, cursor });
    const known: Folders = new Map();
    const start = page.findIndex(({ _id }) => _id === lastFile) + 1;
    let versionsBytes = 0;
    for (const file of page.slice(start)) {
      if (file.type !== "file" || !file.content) continue;
      const secret =
        isSecretFile(file.name) || !(await sharedFolders(ctx, file, known));
      if (!secret) continue;
      const { batch: versions } = await takeBatch(
        ctx.db
          .query("fileVersions")
          .withIndex("by_file_created", (q) => q.eq("fileId", file._id))
          .order("desc"),
        SECRET_VERSIONS,
        PAGE_BYTES / 16,
      );
      secrets.push({
        name: file.name,
        texts: [file.content, ...versions.map(({ content }) => content)],
      });
      versionsBytes += sizeOf(versions);
      if (versionsBytes >= VERSIONS_BYTES) {
        return { secrets, next: `${file._id}:${cursor ?? ""}` };
      }
    }
    return { secrets, next: isDone ? null : `:${continueCursor}` };
  },
});

/* ──────────────────────── Saving a snapshot (server) ─────────────────────── */

/**
 * Starts a snapshot, for a new link or the one there is. Nobody sees it
 * until `finish`.
 */
export const begin = mutation({
  args: serverArgs,
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const { thread, project } = await requireSource(ctx, args);
    const existing = await findThreadShare(ctx, thread._id);
    const version = (existing?.lastVersion ?? 0) + 1;
    let shareId = existing?._id;
    if (shareId) {
      await ctx.db.patch("threadShares", shareId, { lastVersion: version });
    } else {
      shareId = await ctx.db.insert("threadShares", {
        projectId: project._id,
        conversationId: thread._id,
        title: "",
        version: 0,
        lastVersion: version,
        publishedAt: 0,
        truncated: false,
      });
    }
    await ctx.scheduler.runAfter(
      ABANDONED_MS,
      internal.threadSharing.dropAbandoned,
      { shareId, version },
    );
    return { shareId, version, startedAt: Date.now() };
  },
});

const TURNED_OFF = "The link was turned off meanwhile";

/** The share a snapshot is being made for, unless it was turned off. */
const requireOpenShare = async (
  ctx: QueryCtx,
  args: {
    userId: string;
    conversationId: Id<"conversations">;
    shareId: Id<"threadShares">;
  },
) => {
  const { project } = await requireSource(ctx, args);
  const share = await ctx.db.get("threadShares", args.shareId);
  if (share?.conversationId !== args.conversationId) {
    throw new ConvexError(TURNED_OFF);
  }
  return { share, project };
};

/** Saves some of the snapshot; at most a few MB per call. */
export const addPart = mutation({
  args: {
    ...serverArgs,
    shareId: v.id("threadShares"),
    version: v.number(),
    turns: v.array(v.object({ order: v.number(), turn: sharedTurn })),
    diffs: v.array(sharedDiff),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const { share, project } = await requireOpenShare(ctx, args);
    const part = {
      shareId: share._id,
      projectId: project._id,
      version: args.version,
    };
    for (const { order, turn } of args.turns) {
      await ctx.db.insert("sharedTurns", { ...part, order, turn });
    }
    for (const diff of args.diffs) {
      await ctx.db.insert("sharedDiffs", { ...part, ...diff });
    }
  },
});

/** Puts the snapshot in place of the last one. Resolves to the link's token. */
export const finish = mutation({
  args: {
    ...serverArgs,
    shareId: v.id("threadShares"),
    version: v.number(),
    title: v.string(),
    publishedAt: v.number(),
    truncated: v.boolean(),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const { share } = await requireOpenShare(ctx, args);
    const token = share.token ?? generateToken();
    // A newer one was faster: it stays, and this one is dropped.
    if (args.version > share.version) {
      await ctx.db.patch("threadShares", share._id, {
        token,
        version: args.version,
        title: args.title,
        publishedAt: args.publishedAt,
        truncated: args.truncated,
      });
    }
    await ctx.scheduler.runAfter(0, internal.threadSharing.purge, {
      shareId: share._id,
      before: Math.max(args.version, share.version),
    });
    return token;
  },
});

/* ──────────────────────────────── Clean-up ──────────────────────────────── */

/**
 * Deletes the saved rows of a share: all of them, those of one snapshot
 * (`version`), or those of every snapshot `before` one.
 */
export const purge = internalMutation({
  args: {
    shareId: v.id("threadShares"),
    version: v.optional(v.number()),
    before: v.optional(v.number()),
  },
  handler: async (ctx, args): Promise<void> => {
    const { shareId, version, before } = args;
    for (const table of ["sharedTurns", "sharedDiffs"] as const) {
      const { batch, done } = await takeBatch(
        ctx.db.query(table).withIndex("by_share", (q) => {
          const ofShare = q.eq("shareId", shareId);
          if (version !== undefined) return ofShare.eq("version", version);
          return before === undefined ? ofShare : ofShare.lt("version", before);
        }),
        PURGE_BATCH,
      );
      for (const { _id } of batch) await ctx.db.delete(table, _id);
      if (!done) {
        await ctx.scheduler.runAfter(0, internal.threadSharing.purge, args);
        return;
      }
    }
  },
});

/** Removes a snapshot whose making stopped halfway. */
export const dropAbandoned = internalMutation({
  args: { shareId: v.id("threadShares"), version: v.number() },
  handler: async (ctx, { shareId, version }): Promise<void> => {
    const share = await ctx.db.get("threadShares", shareId);
    // Turned off, which removes everything, or the one being served.
    if (!share || share.version === version) return;
    if (!share.token && share.lastVersion === version) {
      await ctx.db.delete("threadShares", shareId);
    }
    await ctx.scheduler.runAfter(0, internal.threadSharing.purge, {
      shareId,
      version,
    });
  },
});
