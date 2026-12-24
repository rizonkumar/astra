/**
 * The small picture of a project's page on its card. An open preview of main
 * takes it. There is one per project, for the people in it only: public links
 * and copies of the project don't have it.
 *
 * The file has an `uploads` row like any other, so it counts as storage, goes
 * with the project, and isn't taken for an upload nobody used.
 */
import { ConvexError, v } from "convex/values";

import { imageTypeOf, MIME_TYPES } from "../src/features/figma/lib/image-type";
import { sha256 } from "../src/lib/sha256";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  action,
  internalMutation,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { freeStorage } from "./lib/accountLimits";
import { findProjectAccess, verifyProjectAccess } from "./lib/guards";
import { MAX_PICTURE_BYTES, PICTURE_GAP_MS } from "./lib/pictureLimits";
import { takeRate } from "./lib/rateLimits";
import { deleteStoredBlob, registerUpload } from "./lib/uploads";

const findPicture = (ctx: QueryCtx, projectId: Id<"projects">) =>
  ctx.db
    .query("projectPictures")
    .withIndex("by_project", (q) => q.eq("projectId", projectId))
    .unique();

/**
 * A project's picture, for anyone in it; null for others. `id` can be a
 * project that is still being created, which has no real id yet.
 */
export const get = query({
  args: { id: v.string() },
  handler: async (ctx, args) => {
    const id = ctx.db.normalizeId("projects", args.id);
    if (!id || !(await findProjectAccess(ctx, id, "view"))) return null;
    const picture = await findPicture(ctx, id);
    return {
      url: picture?.storageId
        ? await ctx.storage.getUrl(picture.storageId)
        : null,
      off: picture?.off ?? false,
      /** Of the last one, also when it was removed: the same isn't kept again. */
      hash: picture?.hash ?? null,
      takenAt: picture?.takenAt ?? 0,
    };
  },
});

const wantsPicture = (picture: Doc<"projectPictures"> | null) =>
  !picture?.off && Date.now() - (picture?.takenAt ?? 0) >= PICTURE_GAP_MS;

/** Whether the caller may save a picture now. Throws when they never may. */
export const begin = internalMutation({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const { userId } = await verifyProjectAccess(ctx, projectId, "edit");
    if (!wantsPicture(await findPicture(ctx, projectId))) return false;
    return (await takeRate(ctx, "upload", userId)) === 0;
  },
});

/** Deletes the stored file, if there is one, and gives its room back. */
const dropFile = async (ctx: MutationCtx, picture: Doc<"projectPictures">) => {
  const { storageId, projectId } = picture;
  if (!storageId) return;
  const stored = await ctx.db.system.get(storageId);
  await deleteStoredBlob(ctx, storageId);
  await freeStorage(ctx, projectId, stored?.size ?? 0);
};

/** Puts a stored picture in place of the last one; false when it came too late. */
export const attach = internalMutation({
  args: {
    projectId: v.id("projects"),
    storageId: v.id("_storage"),
    hash: v.string(),
  },
  handler: async (ctx, { projectId, storageId, hash }) => {
    // Access, the switch and the time can have changed while it was stored.
    const { userId } = await verifyProjectAccess(ctx, projectId, "edit");
    const picture = await findPicture(ctx, projectId);
    if (!wantsPicture(picture)) return false;
    if (picture) await dropFile(ctx, picture);
    await registerUpload(ctx, { userId, projectId, storageId, consumed: true });
    const fields = { storageId, hash, takenAt: Date.now() };
    if (picture) await ctx.db.patch(picture._id, fields);
    else await ctx.db.insert("projectPictures", { projectId, ...fields });
    return true;
  },
});

/** Saves a picture. False when it isn't wanted: turned off, or too soon. */
export const save = action({
  args: { projectId: v.id("projects"), image: v.bytes() },
  handler: async (ctx, { projectId, image }): Promise<boolean> => {
    if (image.byteLength > MAX_PICTURE_BYTES) {
      throw new ConvexError("The picture is too large");
    }
    if (imageTypeOf(new Uint8Array(image)) !== "jpg") {
      throw new ConvexError("The picture has to be a JPEG");
    }
    if (!(await ctx.runMutation(internal.projectPictures.begin, { projectId })))
      return false;
    const hash = await sha256(image);
    const storageId = await ctx.storage.store(
      new Blob([image], { type: MIME_TYPES.jpg }),
    );
    let attached = false;
    try {
      attached = await ctx.runMutation(internal.projectPictures.attach, {
        projectId,
        storageId,
        hash,
      });
    } finally {
      if (!attached) await ctx.storage.delete(storageId);
    }
    return attached;
  },
});

/** Removes the picture. The next one is taken once the page looks different. */
export const remove = mutation({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    await verifyProjectAccess(ctx, projectId, "edit");
    const picture = await findPicture(ctx, projectId);
    if (!picture) return;
    await dropFile(ctx, picture);
    await ctx.db.patch(picture._id, { storageId: undefined });
  },
});

/** Turns pictures of a project off, which removes the one it has, or on again. */
export const setOff = mutation({
  args: { projectId: v.id("projects"), off: v.boolean() },
  handler: async (ctx, { projectId, off }) => {
    await verifyProjectAccess(ctx, projectId);
    const picture = await findPicture(ctx, projectId);
    if ((picture?.off ?? false) === off) return;
    if (picture) await dropFile(ctx, picture);
    // Starts over, so turning them on again gets a picture soon.
    const fields = {
      off,
      storageId: undefined,
      hash: undefined,
      takenAt: undefined,
    };
    if (picture) await ctx.db.patch(picture._id, fields);
    else await ctx.db.insert("projectPictures", { projectId, ...fields });
  },
});
