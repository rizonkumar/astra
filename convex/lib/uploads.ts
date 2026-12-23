/**
 * Composer image uploads, bound to the uploader and project by `uploads`
 * rows (registered right after the upload), so a message can only attach
 * and deletion can only remove blobs uploaded to its project.
 */
import { ConvexError } from "convex/values";

import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { assertStorageRoom, takeStorage } from "./accountLimits";
import { ATTACHMENT_UPLOAD_TTL_MS } from "./attachments";
import type { ProjectAccess } from "./guards";
import { takeRate } from "./rateLimits";

/** Where to upload a file to, for someone with room left who isn't flooding us. */
export const startUpload = async (
  ctx: MutationCtx,
  { userId, project }: ProjectAccess,
) => {
  await assertStorageRoom(ctx, project.ownerId);
  const wait = await takeRate(ctx, "upload", userId);
  if (wait > 0) {
    throw new ConvexError(`Too many uploads at once. Try again in ${wait}s.`);
  }
  return await ctx.storage.generateUploadUrl();
};

/**
 * Binds a fresh blob to who uploaded it and to its project, so a message can
 * attach it. `figma` is set by the server only, for what it read from Figma.
 */
export const registerUpload = async (
  ctx: MutationCtx,
  {
    userId,
    projectId,
    storageId,
    ...fields
  }: {
    userId: string;
    projectId: Id<"projects">;
    storageId: Id<"_storage">;
  } & Pick<Doc<"uploads">, "figma" | "consumed">,
) => {
  const [stored, existing] = await Promise.all([
    ctx.db.system.get(storageId),
    getUpload(ctx, storageId),
  ]);
  if (
    !stored ||
    existing ||
    Date.now() - stored._creationTime > ATTACHMENT_UPLOAD_TTL_MS ||
    (await backsFile(ctx, storageId))
  ) {
    throw new ConvexError(
      "The image didn't upload correctly. Attach it again.",
    );
  }
  await takeStorage(ctx, projectId, stored.size);
  await ctx.db.insert("uploads", {
    ownerId: userId,
    projectId,
    storageId,
    createdAt: Date.now(),
    ...fields,
  });
  return stored;
};

export const getUpload = (
  ctx: QueryCtx | MutationCtx,
  storageId: Id<"_storage">,
) =>
  ctx.db
    .query("uploads")
    .withIndex("by_storage", (q) => q.eq("storageId", storageId))
    .unique();

/**
 * Deletes the blobs (and upload rows) uploaded to this project; others are
 * left alone, and so is a blob that a copy of its message still shows.
 */
export const deleteAttachments = async (
  ctx: MutationCtx,
  projectId: Id<"projects">,
  attachments: { storageId: Id<"_storage"> }[],
) => {
  // One at a time: two of them can be the same image.
  for (const { storageId } of attachments) {
    const upload = await getUpload(ctx, storageId);
    if (upload?.projectId !== projectId) continue;
    if (upload.copies) {
      await ctx.db.patch(upload._id, { copies: upload.copies - 1 });
      continue;
    }
    await ctx.storage.delete(storageId);
    await ctx.db.delete(upload._id);
  }
};

/**
 * Binds a blob to the project file it is about to back. The blob must be a
 * fresh upload nobody else has claimed: a storage id seen elsewhere can't be
 * attached to another user's file (and later deleted with it). Claiming again
 * from the same person and project (a retried batch, a folder re-sync) is fine.
 */
export const claimFileUpload = async (
  ctx: MutationCtx,
  userId: string,
  projectId: Id<"projects">,
  storageId: Id<"_storage">,
) => {
  const [stored, existing] = await Promise.all([
    ctx.db.system.get(storageId),
    getUpload(ctx, storageId),
  ]);
  if (existing) {
    if (existing.ownerId === userId && existing.projectId === projectId) {
      // A composer upload reused as a file blob must not also back a message.
      if (!existing.consumed) {
        await ctx.db.patch(existing._id, { consumed: true });
      }
      return;
    }
  } else if (
    stored &&
    Date.now() - stored._creationTime <= ATTACHMENT_UPLOAD_TTL_MS &&
    !(await backsFile(ctx, storageId))
  ) {
    await takeStorage(ctx, projectId, stored.size);
    await ctx.db.insert("uploads", {
      ownerId: userId,
      projectId,
      storageId,
      createdAt: Date.now(),
      consumed: true,
    });
    return;
  }
  throw new ConvexError("The file didn't upload correctly. Upload it again.");
};

/**
 * Whether a file, deleted or not, already shows this blob: one stored without
 * an upload row.
 */
export const backsFile = async (
  ctx: QueryCtx | MutationCtx,
  storageId: Id<"_storage">,
) =>
  (await ctx.db
    .query("files")
    .withIndex("by_storage", (q) => q.eq("storageId", storageId))
    .first()) !== null ||
  (await ctx.db
    .query("trashedFiles")
    .withIndex("by_storage", (q) => q.eq("storageId", storageId))
    .first()) !== null;

/** Deletes commands with the screenshots they took. */
export const deleteCommands = async (
  ctx: MutationCtx,
  projectId: Id<"projects">,
  commands: Doc<"commands">[],
) => {
  await Promise.all([
    ...commands.map((command) => ctx.db.delete(command._id)),
    deleteAttachments(
      ctx,
      projectId,
      commands.flatMap(({ imageId }) =>
        imageId ? [{ storageId: imageId }] : [],
      ),
    ),
  ]);
};

/** Deletes a stored blob together with its upload row, if it has one. */
export const deleteStoredBlob = async (
  ctx: MutationCtx,
  storageId: Id<"_storage">,
) => {
  const upload = await getUpload(ctx, storageId);
  await ctx.storage.delete(storageId);
  if (upload) await ctx.db.delete(upload._id);
};

/**
 * `deleteStoredBlob` unless a file, deleted or not, still shows the blob: the
 * same upload can back more than one. Delete the row that held it first.
 */
export const deleteUnbackedBlob = async (
  ctx: MutationCtx,
  storageId: Id<"_storage">,
) => {
  if (!(await backsFile(ctx, storageId))) {
    await deleteStoredBlob(ctx, storageId);
  }
};
