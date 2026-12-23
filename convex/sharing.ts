/**
 * Read-only public share links. A project is shared while it holds a
 * `shareToken`; anyone with the token can read its files, and signed-in
 * visitors can clone them into a project of their own. Files that may hold
 * secrets (see `src/lib/secret-paths.ts`) are in neither.
 */
import { ConvexError, v, type Infer } from "convex/values";

import { isSecretDir, isSecretFile } from "../src/lib/secret-paths";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  internalMutation,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import {
  assertProjectRoom,
  assertStorageRoom,
  getSize,
  takeStorage,
} from "./lib/accountLimits";
import { takeBatch } from "./lib/batches";
import { findChild } from "./lib/files";
import { verifyAuth, verifyProjectAccess } from "./lib/guards";
import { ensureFolder } from "./lib/paths";
import { generateToken, isToken } from "./lib/tokens";
import { reachMilestone } from "./lib/milestones";

/** The public view lists at most this many entries of a project. */
const MAX_LISTED_ENTRIES = 2000;
/** Bytes read for that listing: a file's text comes with its row. */
const MAX_LISTED_BYTES = 8 * 1024 * 1024;
/** Entries copied per step of a clone. */
const CLONE_BATCH = { numItems: 200, maximumBytesRead: 3 * 1024 * 1024 };

const findSharedProject = (ctx: QueryCtx, token: string) =>
  isToken(token)
    ? ctx.db
        .query("projects")
        .withIndex("by_share_token", (q) => q.eq("shareToken", token))
        .filter((q) => q.eq(q.field("deletedAt"), undefined))
        .unique()
    : Promise.resolve(null);

/** Whether an entry by itself may hold secrets, like `.env` or `.ssh`. */
const isSecretEntry = ({ name, type }: Pick<Doc<"files">, "name" | "type">) =>
  type === "folder" ? isSecretDir(name) : isSecretFile(name);

/** Folders already looked up, by id. */
export type Folders = Map<Id<"files">, Doc<"files"> | null>;

/**
 * An entry's folders, outermost first, or null when it isn't shared: it or a
 * folder around it may hold secrets, or its folder is gone.
 */
export const sharedFolders = async (
  ctx: QueryCtx,
  entry: Doc<"files">,
  known: Folders = new Map(),
) => {
  if (isSecretEntry(entry)) return null;
  const folders: Doc<"files">[] = [];
  let id = entry.parentId;
  while (id) {
    const folder: Doc<"files"> | null = known.has(id)
      ? known.get(id)!
      : await ctx.db.get(id);
    known.set(id, folder);
    if (!folder || isSecretEntry(folder)) return null;
    folders.unshift(folder);
    id = folder.parentId;
  }
  return folders;
};

/** The project's share token, if a link is active. Owner only. */
export const getStatus = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    const { project } = await verifyProjectAccess(ctx, args.projectId);
    return { token: project.shareToken ?? null };
  },
});

/** Turns the share link on (keeping an existing token) and returns its token. */
export const enable = mutation({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    const { project } = await verifyProjectAccess(ctx, args.projectId);
    if (project.shareToken) return project.shareToken;
    const shareToken = generateToken();
    await ctx.db.patch(project._id, { shareToken });
    return shareToken;
  },
});

/** Revokes the link; a later `enable` issues a new token. */
export const disable = mutation({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    await verifyProjectAccess(ctx, args.projectId);
    await ctx.db.patch(args.projectId, { shareToken: undefined });
  },
});

/** Public: the shared project's name and file tree (no contents), or null. */
export const getShared = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const project = await findSharedProject(ctx, args.token);
    if (!project) return null;

    const known: Folders = new Map();
    const entries: Doc<"files">[] = [];
    const { batch, done } = await takeBatch(
      ctx.db
        .query("files")
        .withIndex("by_project", (q) => q.eq("projectId", project._id)),
      MAX_LISTED_ENTRIES,
      MAX_LISTED_BYTES,
    );
    for (const entry of batch) {
      if (entry.type === "folder") known.set(entry._id, entry);
    }
    for (const entry of batch) {
      if (await sharedFolders(ctx, entry, known)) entries.push(entry);
    }
    return {
      name: project.name,
      updatedAt: project.updatedAt,
      template: project.template ?? null,
      truncated: !done,
      entries: entries.map((file) => ({
        _id: file._id,
        parentId: file.parentId ?? null,
        name: file.name,
        type: file.type,
        binary: file.storageId !== undefined,
      })),
    };
  },
});

/**
 * Public: one file of a shared project, or null when it isn't shared. Binary
 * files come back as a URL.
 */
export const getSharedFile = query({
  args: { token: v.string(), fileId: v.id("files") },
  handler: async (ctx, args) => {
    const project = await findSharedProject(ctx, args.token);
    if (!project) return null;
    const file = await ctx.db.get(args.fileId);
    if (!file || file.projectId !== project._id || file.type !== "file") {
      return null;
    }
    if (!(await sharedFolders(ctx, file))) return null;
    return file.storageId
      ? {
          name: file.name,
          binary: true as const,
          url: await ctx.storage.getUrl(file.storageId),
        }
      : {
          name: file.name,
          binary: false as const,
          content: file.content ?? "",
        };
  },
});

/** Files a clone leaves out so far. */
const cloneSkipped = v.object({ binaries: v.number(), secrets: v.number() });

const countFiles = (count: number, what: string) =>
  `${count} ${what} ${count === 1 ? "file" : "files"}`;

/** "Left out 2 binary files and 1 secret file.", or undefined. */
const describeSkipped = ({ binaries, secrets }: Infer<typeof cloneSkipped>) => {
  const parts = [
    binaries > 0 && countFiles(binaries, "binary"),
    secrets > 0 && `${countFiles(secrets, "secret")} (like .env)`,
  ].filter(Boolean);
  return parts.length > 0 ? `Left out ${parts.join(" and ")}.` : undefined;
};

/** Copies one batch of `source` into `projectId`, then queues the next one. */
const copyBatch = async (
  ctx: MutationCtx,
  source: Doc<"projects">,
  {
    token,
    projectId,
    cursor,
    skipped: before,
  }: {
    token: string;
    projectId: Id<"projects">;
    cursor: string | null;
    skipped: Infer<typeof cloneSkipped>;
  },
) => {
  const skipped = { ...before };
  const known: Folders = new Map();
  const now = Date.now();
  const { page, isDone, continueCursor } = await ctx.db
    .query("files")
    .withIndex("by_project", (q) => q.eq("projectId", source._id))
    .paginate({ cursor, ...CLONE_BATCH });

  for (const entry of page) {
    const folders = await sharedFolders(ctx, entry, known);
    if (!folders) {
      if (entry.type === "file") skipped.secrets += 1;
      continue;
    }
    if (entry.storageId) {
      skipped.binaries += 1;
      continue;
    }
    const names = folders.map((folder) => folder.name);
    if (entry.type === "folder") {
      await ensureFolder(ctx, projectId, [...names, entry.name].join("/"));
      continue;
    }
    const parentId = await ensureFolder(
      ctx,
      projectId,
      names.join("/") || null,
    );
    // Moved in the original while this runs, so its page came twice.
    if (await findChild(ctx, projectId, parentId, entry.name)) continue;
    await ctx.db.insert("files", {
      projectId,
      parentId,
      name: entry.name,
      type: "file",
      content: entry.content ?? "",
      updatedAt: now,
    });
  }

  const note = isDone ? describeSkipped(skipped) : undefined;
  await ctx.db.patch(projectId, {
    updatedAt: now,
    importStatus: isDone ? (note ? "completed" : undefined) : "importing",
    importError: note,
  });
  if (!isDone) {
    await ctx.scheduler.runAfter(0, internal.sharing.copyMore, {
      token,
      projectId,
      cursor: continueCursor,
      skipped,
    });
  }
  return { done: isDone, note: note ?? null };
};

/**
 * Copies a shared project's text files and folders into a new project owned
 * by the caller; a large one goes on in the background. Left out are files
 * that may hold secrets, and binary files: their stored blobs belong to the
 * original project. Returns the new project and what was left out.
 */
export const cloneShared = mutation({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const identity = await verifyAuth(ctx);
    const source = await findSharedProject(ctx, args.token);
    if (!source) throw new ConvexError("This share link is no longer active");
    await assertProjectRoom(ctx, identity.subject);
    await reachMilestone(ctx, identity.subject, "projectAt");
    // Asked for the whole copy now: it can't stop halfway for lack of room.
    const size = await getSize(ctx, source._id);
    await assertStorageRoom(ctx, identity.subject, size?.bytes);

    const projectId = await ctx.db.insert("projects", {
      name: source.name,
      ownerId: identity.subject,
      updatedAt: Date.now(),
      ...(source.template && { template: source.template }),
      ...(source.settings && { settings: source.settings }),
    });
    await takeStorage(ctx, projectId, size?.bytes ?? 0);
    const { done, note } = await copyBatch(ctx, source, {
      token: args.token,
      projectId,
      cursor: null,
      skipped: { binaries: 0, secrets: 0 },
    });
    return { projectId, done, note };
  },
});

/** Later batches of `cloneShared`. */
export const copyMore = internalMutation({
  args: {
    token: v.string(),
    projectId: v.id("projects"),
    cursor: v.string(),
    skipped: cloneSkipped,
  },
  handler: async (ctx, args): Promise<void> => {
    // The copy was deleted meanwhile.
    if (!(await ctx.db.get(args.projectId))) return;
    const source = await findSharedProject(ctx, args.token);
    if (!source) {
      await ctx.db.patch(args.projectId, {
        importStatus: "completed",
        importError:
          "Sharing was turned off before every file was copied, so some are missing.",
      });
      return;
    }
    await copyBatch(ctx, source, args);
  },
});
