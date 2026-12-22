/**
 * Read-only public share links. A project is shared while it holds a
 * `shareToken`; anyone with the token can read its files, and signed-in
 * visitors can clone them into a project of their own.
 */
import { ConvexError, v } from "convex/values";

import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { verifyAuth, verifyProjectAccess } from "./lib/guards";

/** 18 random bytes → 24 base64url characters (144 bits). */
const TOKEN_BYTES = 18;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{24}$/;

/** Shared projects larger than this are listed only up to the cap. */
const MAX_SHARED_ENTRIES = 2000;

const BASE64URL =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

const generateToken = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(TOKEN_BYTES));
  let token = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const chunk = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    token +=
      BASE64URL[(chunk >> 18) & 63] +
      BASE64URL[(chunk >> 12) & 63] +
      BASE64URL[(chunk >> 6) & 63] +
      BASE64URL[chunk & 63];
  }
  return token;
};

const findSharedProject = (ctx: QueryCtx, token: string) =>
  TOKEN_PATTERN.test(token)
    ? ctx.db
        .query("projects")
        .withIndex("by_share_token", (q) => q.eq("shareToken", token))
        .filter((q) => q.eq(q.field("deletedAt"), undefined))
        .unique()
    : Promise.resolve(null);

const listProjectFiles = (ctx: QueryCtx, projectId: Id<"projects">) =>
  ctx.db
    .query("files")
    .withIndex("by_project", (q) => q.eq("projectId", projectId))
    .take(MAX_SHARED_ENTRIES);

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

    const files = await listProjectFiles(ctx, project._id);
    return {
      name: project.name,
      updatedAt: project.updatedAt,
      template: project.template ?? null,
      truncated: files.length === MAX_SHARED_ENTRIES,
      entries: files.map((file) => ({
        _id: file._id,
        parentId: file.parentId ?? null,
        name: file.name,
        type: file.type,
        binary: file.storageId !== undefined,
      })),
    };
  },
});

/** Public: one file of a shared project. Binary files come back as a URL. */
export const getSharedFile = query({
  args: { token: v.string(), fileId: v.id("files") },
  handler: async (ctx, args) => {
    const project = await findSharedProject(ctx, args.token);
    if (!project) return null;
    const file = await ctx.db.get(args.fileId);
    if (!file || file.projectId !== project._id || file.type !== "file") {
      return null;
    }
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

/**
 * Copies a shared project's text files and folders into a new project owned
 * by the caller. Binary files are skipped: their stored blobs belong to the
 * original project. Returns the new project's id and how many were skipped.
 */
export const cloneShared = mutation({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const identity = await verifyAuth(ctx);
    const source = await findSharedProject(ctx, args.token);
    if (!source) throw new ConvexError("This share link is no longer active");

    const files = await listProjectFiles(ctx, source._id);
    const now = Date.now();
    const projectId = await ctx.db.insert("projects", {
      name: source.name,
      ownerId: identity.subject,
      updatedAt: now,
      ...(source.template && { template: source.template }),
      ...(source.settings && { settings: source.settings }),
    });

    const childrenOf = new Map<Id<"files"> | undefined, Doc<"files">[]>();
    for (const file of files) {
      const siblings = childrenOf.get(file.parentId) ?? [];
      siblings.push(file);
      childrenOf.set(file.parentId, siblings);
    }

    let skipped = 0;
    const queue: {
      from: Id<"files"> | undefined;
      to: Id<"files"> | undefined;
    }[] = [{ from: undefined, to: undefined }];
    // Folders are appended while walking, so this visits them breadth-first.
    for (const next of queue) {
      for (const file of childrenOf.get(next.from) ?? []) {
        if (file.storageId) {
          skipped++;
          continue;
        }
        const id = await ctx.db.insert("files", {
          projectId,
          parentId: next.to,
          name: file.name,
          type: file.type,
          ...(file.type === "file" && { content: file.content ?? "" }),
          updatedAt: now,
        });
        if (file.type === "folder") queue.push({ from: file._id, to: id });
      }
    }

    return { projectId, skippedBinaries: skipped };
  },
});
