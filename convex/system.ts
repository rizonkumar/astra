/**
 * Functions for trusted server code (Next.js route handlers and Inngest
 * functions) that run without an end-user Clerk session. Every function
 * requires the shared internal key.
 *
 * File operations are path based ("src/app/page.tsx") because that is what
 * the coding agent reasons about. Errors the agent should see are thrown as
 * `ConvexError`s so their message survives production redaction.
 */
import { ConvexError, v } from "convex/values";

import type { Doc, Id } from "./_generated/dataModel";
import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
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
    const assistantMessageId = await ctx.db.insert("messages", {
      conversationId,
      projectId,
      role: "assistant",
      content: "",
      status: "processing",
    });

    return { projectId, conversationId, assistantMessageId };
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
    const assistantMessageId = await ctx.db.insert("messages", {
      conversationId: args.conversationId,
      projectId,
      role: "assistant",
      content: "",
      status: "processing",
    });
    await touchConversation(ctx, args.conversationId);

    return { assistantMessageId, projectId, cancelledMessageIds };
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

    await ctx.db.patch(args.messageId, {
      content: "",
      status: "processing",
      error: undefined,
      toolActivity: undefined,
      modelId: undefined,
    });
    await touchConversation(ctx, message.conversationId);

    return { cancelledMessageIds };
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
 * Updates a running reply. Returns `false` (and writes nothing) once the reply
 * is no longer processing, e.g. after the user cancelled it.
 */
export const updateMessage = mutation({
  args: {
    internalKey,
    messageId: v.id("messages"),
    content: v.optional(v.string()),
    modelId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    const message = await ctx.db.get(args.messageId);
    if (message?.status !== "processing") return false;

    await ctx.db.patch(args.messageId, {
      ...(args.content !== undefined && { content: args.content }),
      ...(args.modelId !== undefined && { modelId: args.modelId }),
    });
    return true;
  },
});

/** Settles a running reply as completed or failed. No-op if already settled. */
export const finishMessage = mutation({
  args: {
    internalKey,
    messageId: v.id("messages"),
    status: v.union(v.literal("completed"), v.literal("failed")),
    content: v.optional(v.string()),
    error: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    const message = await ctx.db.get(args.messageId);
    if (message?.status !== "processing") return false;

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
    messageId: v.id("messages"),
    activity: toolActivity,
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    const message = await ctx.db.get(args.messageId);
    if (message?.status !== "processing") return;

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

/** An in-memory index of a project's files by path. */
class FileTree {
  private readonly byId: Map<Id<"files">, FileDoc>;
  private readonly paths = new Map<Id<"files">, string>();
  readonly byPath = new Map<string, FileDoc>();

  constructor(files: FileDoc[]) {
    this.byId = new Map(files.map((file) => [file._id, file]));
    for (const file of files) {
      this.byPath.set(this.pathOf(file), file);
    }
  }

  static async load(ctx: QueryCtx, projectId: Id<"projects">) {
    const files = await ctx.db
      .query("files")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .collect();
    return new FileTree(files);
  }

  pathOf(file: FileDoc): string {
    const cached = this.paths.get(file._id);
    if (cached) return cached;

    const parent = file.parentId ? this.byId.get(file.parentId) : undefined;
    const path = parent ? `${this.pathOf(parent)}/${file.name}` : file.name;
    this.paths.set(file._id, path);
    return path;
  }

  add(file: FileDoc) {
    this.byId.set(file._id, file);
    this.byPath.set(this.pathOf(file), file);
  }

  get(path: string) {
    return this.byPath.get(path);
  }

  require(path: string, type?: FileDoc["type"]) {
    const file = this.byPath.get(path);
    if (!file) {
      return fail(
        `"${path}" does not exist. Call listFiles to see the project.`,
      );
    }
    if (type && file.type !== type) {
      return fail(`"${path}" is a ${file.type}, not a ${type}`);
    }
    return file;
  }

  descendantsOf(folder: FileDoc) {
    const prefix = `${this.pathOf(folder)}/`;
    return [...this.byPath.entries()]
      .filter(([path]) => path.startsWith(prefix))
      .map(([, file]) => file);
  }
}

/** Returns the id of the folder at `path`, creating missing folders. */
const ensureFolder = async (
  ctx: MutationCtx,
  tree: FileTree,
  projectId: Id<"projects">,
  path: string | null,
): Promise<Id<"files"> | undefined> => {
  if (path === null) return undefined;

  const existing = tree.get(path);
  if (existing) {
    if (existing.type !== "folder") fail(`"${path}" is a file, not a folder`);
    return existing._id;
  }

  const { parentPath, name } = splitPath(path);
  const parentId = await ensureFolder(ctx, tree, projectId, parentPath);
  const doc = {
    projectId,
    parentId,
    name,
    type: "folder" as const,
    updatedAt: Date.now(),
  };
  const id = await ctx.db.insert("files", doc);
  tree.add({ ...doc, _id: id, _creationTime: Date.now() });
  return id;
};

const writeNewFile = async (
  ctx: MutationCtx,
  tree: FileTree,
  projectId: Id<"projects">,
  rawPath: string,
  content: string,
) => {
  const path = normalizePath(rawPath);
  if (tree.get(path)) {
    fail(`"${path}" already exists. Use updateFile to change it.`);
  }

  const { parentPath, name } = splitPath(path);
  const parentId = await ensureFolder(ctx, tree, projectId, parentPath);
  const doc = {
    projectId,
    parentId,
    name,
    type: "file" as const,
    content,
    updatedAt: Date.now(),
  };
  const id = await ctx.db.insert("files", doc);
  tree.add({ ...doc, _id: id, _creationTime: Date.now() });
  return path;
};

const errorMessage = (error: unknown) =>
  error instanceof ConvexError
    ? String(error.data)
    : error instanceof Error
      ? error.message
      : "Unknown error";

const fileOpArgs = { internalKey, projectId: v.id("projects") };

/** Every file and folder in the project, sorted by path. */
export const listFiles = query({
  args: fileOpArgs,
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    const tree = await FileTree.load(ctx, args.projectId);
    return [...tree.byPath.entries()]
      .map(([path, file]) => ({
        path,
        type: file.type,
        binary: file.storageId !== undefined,
      }))
      .sort((a, b) => a.path.localeCompare(b.path));
  },
});

export const readFiles = query({
  args: { ...fileOpArgs, paths: v.array(v.string()) },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    const tree = await FileTree.load(ctx, args.projectId);
    return args.paths.map((rawPath) => {
      try {
        const path = normalizePath(rawPath);
        const file = tree.require(path, "file");
        if (file.storageId) {
          return { path, error: "Binary file; contents cannot be read" };
        }
        return { path, content: file.content ?? "" };
      } catch (error) {
        return { path: rawPath, error: errorMessage(error) };
      }
    });
  },
});

export const createFile = mutation({
  args: { ...fileOpArgs, path: v.string(), content: v.string() },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    const tree = await FileTree.load(ctx, args.projectId);
    const path = await writeNewFile(
      ctx,
      tree,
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

    const tree = await FileTree.load(ctx, args.projectId);
    const results: { path: string; error?: string }[] = [];

    for (const file of args.files) {
      try {
        const path = await writeNewFile(
          ctx,
          tree,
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

    const tree = await FileTree.load(ctx, args.projectId);
    const path = normalizePath(args.path);
    const file = tree.require(path, "file");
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

    const tree = await FileTree.load(ctx, args.projectId);
    const path = normalizePath(args.path);
    if (tree.get(path)) fail(`"${path}" already exists`);

    await ensureFolder(ctx, tree, args.projectId, path);
    await touchProject(ctx, args.projectId);
    return path;
  },
});

/** Renames a file or folder in place (same parent folder). */
export const renameFile = mutation({
  args: { ...fileOpArgs, path: v.string(), newName: v.string() },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    const tree = await FileTree.load(ctx, args.projectId);
    const path = normalizePath(args.path);
    const file = tree.require(path);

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
    if (newPath !== path && tree.get(newPath)) {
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

    const tree = await FileTree.load(ctx, args.projectId);
    const deleted = new Set<Id<"files">>();
    const results: { path: string; error?: string }[] = [];

    for (const rawPath of args.paths) {
      try {
        const path = normalizePath(rawPath);
        const file = tree.require(path);
        const targets =
          file.type === "folder" ? [file, ...tree.descendantsOf(file)] : [file];

        for (const target of targets) {
          if (deleted.has(target._id)) continue;
          deleted.add(target._id);
          if (target.storageId) await ctx.storage.delete(target.storageId);
          await ctx.db.delete(target._id);
        }
        results.push({ path });
      } catch (error) {
        results.push({ path: rawPath, error: errorMessage(error) });
      }
    }

    if (deleted.size > 0) {
      await touchProject(ctx, args.projectId);
    }
    return results;
  },
});
