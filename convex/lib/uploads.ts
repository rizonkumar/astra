/**
 * Composer image uploads, bound to the uploader and project by `uploads`
 * rows (registered right after the upload), so a message can only attach
 * and deletion can only remove blobs the project's owner uploaded.
 */
import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

export const getUpload = (
  ctx: QueryCtx | MutationCtx,
  storageId: Id<"_storage">,
) =>
  ctx.db
    .query("uploads")
    .withIndex("by_storage", (q) => q.eq("storageId", storageId))
    .unique();

/** Deletes the blobs (and upload rows) of attachments `ownerId` uploaded; others are left alone. */
export const deleteOwnedAttachments = async (
  ctx: MutationCtx,
  ownerId: string,
  attachments: { storageId: Id<"_storage"> }[],
) => {
  await Promise.all(
    attachments.map(async ({ storageId }) => {
      const upload = await getUpload(ctx, storageId);
      if (upload?.ownerId !== ownerId) return;
      await ctx.storage.delete(storageId);
      await ctx.db.delete(upload._id);
    }),
  );
};
