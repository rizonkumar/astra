/**
 * Functions for trusted server code (Next.js route handlers and Inngest
 * functions) that run without an end-user Clerk session. Every function
 * requires the shared internal key.
 *
 * File operations are path based ("src/app/page.tsx") because that is what
 * the coding agent reasons about. Errors the agent should see are thrown as
 * `ConvexError`s so their message survives production redaction.
 */
import { paginationOptsValidator } from "convex/server";
import { ConvexError, v } from "convex/values";

import type { Doc, Id } from "./_generated/dataModel";
import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { deleteTree, findChild } from "./lib/files";
import { validateInternalKey } from "./lib/guards";
import { toolActivity } from "./schema";

const internalKey = v.string();

const touchProject = (ctx: MutationCtx, projectId: Id<"projects">) =>
  ctx.db.patch(projectId, { updatedAt: Date.now() });

const touchConversation = (
  ctx: MutationCtx,
  conversationId: Id<"conversations">,
) => ctx.db.patch(conversationId, { updatedAt: Date.now() });

/* ────────────────────────────── Conversations ────────────────────────────── */

/** Conversation plus the owner of its project, for ownership checks. */
export const getConversation = query({
  args: { internalKey, conversationId: v.id("conversations") },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    const conversation = await ctx.db.get(args.conversationId);
    if (!conversation) return null;

    const project = await ctx.db.get(conversation.projectId);
    if (!project) return null;

    return { conversation, ownerId: project.ownerId };
  },
});

export const getProjectOwner = query({
  args: { internalKey, projectId: v.id("projects") },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const project = await ctx.db.get(args.projectId);
    return project?.ownerId ?? null;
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
    const title = args.title.trim().slice(0, 80);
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
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    const now = Date.now();
    const projectId = await ctx.db.insert("projects", {
      name: args.name,
      ownerId: args.ownerId,
      updatedAt: now,
    });
    const conversationId = await ctx.db.insert("conversations", {
      projectId,
      title: args.conversationTitle,
      updatedAt: now,
    });
    await ctx.db.insert("messages", {
      conversationId,
      projectId,
      role: "user",
      content: args.prompt,
    });
    const runId = crypto.randomUUID();
    const assistantMessageId = await ctx.db.insert("messages", {
      conversationId,
      projectId,
      role: "assistant",
      content: "",
      status: "processing",
      runId,
    });

    return { projectId, conversationId, assistantMessageId, runId };
  },
});

/* ──────────────────────────────── Messages ──────────────────────────────── */

const cancelProcessing = async (
  ctx: MutationCtx,
  messages: Doc<"messages">[],
) => {
  const processing = messages.filter((m) => m.status === "processing");
  await Promise.all(
    processing.map((m) => ctx.db.patch(m._id, { status: "cancelled" })),
  );
  return processing.map((m) => m._id);
};

const getProcessingInProject = (ctx: QueryCtx, projectId: Id<"projects">) =>
  ctx.db
    .query("messages")
    .withIndex("by_project_status", (q) =>
      q.eq("projectId", projectId).eq("status", "processing"),
    )
    .collect();

/** Message plus the owner of its project, for ownership checks. */
export const getMessage = query({
  args: { internalKey, messageId: v.id("messages") },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    const message = await ctx.db.get(args.messageId);
    if (!message) return null;

    const project = await ctx.db.get(message.projectId);
    if (!project) return null;

    return { message, ownerId: project.ownerId };
  },
});

/**
 * Starts a new user → assistant exchange. Any reply still running in the
 * project is cancelled first; its ids are returned so the caller can stop the
 * matching background runs.
 */
export const startExchange = mutation({
  args: {
    internalKey,
    conversationId: v.id("conversations"),
    content: v.string(),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    const conversation = await ctx.db.get(args.conversationId);
    if (!conversation) {
      throw new ConvexError("Conversation not found");
    }
    const { projectId } = conversation;

    const cancelledMessageIds = await cancelProcessing(
      ctx,
      await getProcessingInProject(ctx, projectId),
    );

    await ctx.db.insert("messages", {
      conversationId: args.conversationId,
      projectId,
      role: "user",
      content: args.content,
    });
    const runId = crypto.randomUUID();
    const assistantMessageId = await ctx.db.insert("messages", {
      conversationId: args.conversationId,
      projectId,
      role: "assistant",
      content: "",
      status: "processing",
      runId,
    });
    await touchConversation(ctx, args.conversationId);

    return { assistantMessageId, projectId, cancelledMessageIds, runId };
  },
});

/** Resets a failed or cancelled assistant reply so it can be generated again. */
export const resetMessageForRetry = mutation({
  args: { internalKey, messageId: v.id("messages") },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    const message = await ctx.db.get(args.messageId);
    if (!message || message.role !== "assistant") {
      throw new ConvexError("Message not found");
    }
    if (message.status === "processing") {
      throw new ConvexError("This reply is already running");
    }

    const cancelledMessageIds = await cancelProcessing(
      ctx,
      await getProcessingInProject(ctx, message.projectId),
    );

    const runId = crypto.randomUUID();
    await ctx.db.patch(args.messageId, {
      content: "",
      status: "processing",
      error: undefined,
      toolActivity: undefined,
      modelId: undefined,
      runId,
    });
    await touchConversation(ctx, message.conversationId);

    return { cancelledMessageIds, runId };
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
 */
export const updateMessage = mutation({
  args: {
    internalKey,
    ...runArgs,
    content: v.optional(v.string()),
    modelId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    if (!(await getRunningMessage(ctx, args))) return false;

    await ctx.db.patch(args.messageId, {
      ...(args.content !== undefined && { content: args.content }),
      ...(args.modelId !== undefined && { modelId: args.modelId }),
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
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    const message = await getRunningMessage(ctx, args);
    if (!message) return false;

    await ctx.db.patch(args.messageId, {
      status: args.status,
      error: args.error,
      ...(args.content !== undefined && { content: args.content }),
    });
    await touchConversation(ctx, message.conversationId);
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
    });
  },
});

/** Cancels one running reply, or every running reply in a project. */
export const cancelProcessingMessages = mutation({
  args: {
    internalKey,
    projectId: v.optional(v.id("projects")),
    messageId: v.optional(v.id("messages")),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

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

type FileDoc = Doc<"files">;

const fail = (message: string): never => {
  throw new ConvexError(message);
};

/** Normalizes "./src//app/" → "src/app" and rejects traversal. */
const normalizePath = (raw: string) => {
  const segments = raw
    .trim()
    .replace(/\\/g, "/")
    .split("/")
    .filter((segment) => segment && segment !== ".");

  if (segments.length === 0) fail("Path cannot be empty");
  if (segments.includes(".."))
    fail(`Invalid path "${raw}": ".." is not allowed`);
  return segments.join("/");
};

const splitPath = (path: string) => {
  const index = path.lastIndexOf("/");
  return index === -1
    ? { parentPath: null, name: path }
    : { parentPath: path.slice(0, index), name: path.slice(index + 1) };
};

/** The file or folder at a normalized path: one index lookup per segment. */
const resolvePath = async (
  ctx: QueryCtx,
  projectId: Id<"projects">,
  path: string,
) => {
  let current: FileDoc | null = null;
  for (const name of path.split("/")) {
    current = await findChild(ctx, projectId, current?._id, name);
    if (!current) return null;
  }
  return current;
};

const requirePath = async (
  ctx: QueryCtx,
  projectId: Id<"projects">,
  path: string,
  type?: FileDoc["type"],
) => {
  const file = await resolvePath(ctx, projectId, path);
  if (!file) {
    return fail(`"${path}" does not exist. Call listFiles to see the project.`);
  }
  if (type && file.type !== type) {
    return fail(`"${path}" is a ${file.type}, not a ${type}`);
  }
  return file;
};

/** Returns the id of the folder at `path`, creating missing folders. */
const ensureFolder = async (
  ctx: MutationCtx,
  projectId: Id<"projects">,
  path: string | null,
): Promise<Id<"files"> | undefined> => {
  if (path === null) return undefined;

  const existing = await resolvePath(ctx, projectId, path);
  if (existing) {
    if (existing.type !== "folder") fail(`"${path}" is a file, not a folder`);
    return existing._id;
  }

  const { parentPath, name } = splitPath(path);
  return await ctx.db.insert("files", {
    projectId,
    parentId: await ensureFolder(ctx, projectId, parentPath),
    name,
    type: "folder",
    updatedAt: Date.now(),
  });
};

const writeNewFile = async (
  ctx: MutationCtx,
  projectId: Id<"projects">,
  rawPath: string,
  content: string,
) => {
  const path = normalizePath(rawPath);
  if (await resolvePath(ctx, projectId, path)) {
    fail(`"${path}" already exists. Use updateFile to change it.`);
  }

  const { parentPath, name } = splitPath(path);
  await ctx.db.insert("files", {
    projectId,
    parentId: await ensureFolder(ctx, projectId, parentPath),
    name,
    type: "file",
    content,
    updatedAt: Date.now(),
  });
  return path;
};

const errorMessage = (error: unknown) =>
  error instanceof ConvexError
    ? String(error.data)
    : error instanceof Error
      ? error.message
      : "Unknown error";

const fileOpArgs = { internalKey, projectId: v.id("projects") };

/**
 * One page of the project's files and folders as metadata (no content), for
 * building the full path list. Page through with `continueCursor` until
 * `isDone`; bound pages with `maximumBytesRead` since docs carry content.
 */
export const listFileEntries = query({
  args: { ...fileOpArgs, paginationOpts: paginationOptsValidator },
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

export const readFiles = query({
  args: { ...fileOpArgs, paths: v.array(v.string()) },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    return await Promise.all(
      args.paths.map(async (rawPath) => {
        try {
          const path = normalizePath(rawPath);
          const file = await requirePath(ctx, args.projectId, path, "file");
          if (file.storageId) {
            return { path, error: "Binary file; contents cannot be read" };
          }
          return { path, content: file.content ?? "" };
        } catch (error) {
          return { path: rawPath, error: errorMessage(error) };
        }
      }),
    );
  },
});

export const createFile = mutation({
  args: { ...fileOpArgs, path: v.string(), content: v.string() },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    const path = await writeNewFile(
      ctx,
      args.projectId,
      args.path,
      args.content,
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
    validateInternalKey(args.internalKey);

    const results: { path: string; error?: string }[] = [];

    for (const file of args.files) {
      try {
        const path = await writeNewFile(
          ctx,
          args.projectId,
          file.path,
          file.content,
        );
        results.push({ path });
      } catch (error) {
        results.push({ path: file.path, error: errorMessage(error) });
      }
    }

    if (results.some((result) => !result.error)) {
      await touchProject(ctx, args.projectId);
    }
    return results;
  },
});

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
    validateInternalKey(args.internalKey);

    const path = normalizePath(args.path);
    const file = await requirePath(ctx, args.projectId, path, "file");
    if (file.storageId) fail(`"${path}" is a binary file and cannot be edited`);

    let content = args.content;
    if (content === undefined) {
      if (!args.edits?.length) fail("Provide either content or edits");
      content = file.content ?? "";
      for (const [index, edit] of (args.edits ?? []).entries()) {
        const matches = edit.find ? content.split(edit.find).length - 1 : 0;
        if (matches !== 1) {
          fail(
            `Edit ${index + 1}: "find" text matched ${matches} times in "${path}" (it must match exactly once). Re-read the file and include more surrounding lines.`,
          );
        }
        content = content.replace(edit.find, () => edit.replace);
      }
    }

    await ctx.db.patch(file._id, { content, updatedAt: Date.now() });
    await touchProject(ctx, args.projectId);
    return { path, lines: content.split("\n").length };
  },
});

export const createFolder = mutation({
  args: { ...fileOpArgs, path: v.string() },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    const path = normalizePath(args.path);
    if (await resolvePath(ctx, args.projectId, path)) {
      fail(`"${path}" already exists`);
    }

    await ensureFolder(ctx, args.projectId, path);
    await touchProject(ctx, args.projectId);
    return path;
  },
});

/** Renames a file or folder in place (same parent folder). */
export const renameFile = mutation({
  args: { ...fileOpArgs, path: v.string(), newName: v.string() },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    const path = normalizePath(args.path);
    const file = await requirePath(ctx, args.projectId, path);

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
    if (
      newName !== file.name &&
      (await findChild(ctx, args.projectId, file.parentId, newName))
    ) {
      fail(`"${newPath}" already exists`);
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
    validateInternalKey(args.internalKey);

    const deleted: string[] = [];
    const results: { path: string; error?: string }[] = [];

    for (const rawPath of args.paths) {
      try {
        const path = normalizePath(rawPath);
        const insideDeleted = deleted.some(
          (done) => path === done || path.startsWith(`${done}/`),
        );
        if (!insideDeleted) {
          await deleteTree(ctx, await requirePath(ctx, args.projectId, path));
          deleted.push(path);
        }
        results.push({ path });
      } catch (error) {
        results.push({ path: rawPath, error: errorMessage(error) });
      }
    }

    if (deleted.length > 0) {
      await touchProject(ctx, args.projectId);
    }
    return results;
  },
});
