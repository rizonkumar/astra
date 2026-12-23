/**
 * Figma: each person's own access token, and the frames they attach. The
 * token is encrypted on the Next.js server, which is also the only place that
 * talks to Figma; other members of a project never see or use it.
 */
import { ConvexError, v } from "convex/values";

import { mutation, query } from "./_generated/server";
import { FIGMA_FRAME_FILES, MAX_FIGMA_NAME_LENGTH } from "./lib/attachments";
import {
  getLiveProject,
  getProjectRole,
  roleAllows,
  validateInternalKey,
  verifyAuth,
} from "./lib/guards";
import { registerUpload } from "./lib/uploads";
import { findSettings, getOrCreateSettings } from "./lib/userSettings";
import { figmaFrame } from "./schema";

const MAX_TOKEN_PAYLOAD = 4096;
const MAX_HINT = 8;

/** Whether the caller saved a token, by its last characters only. */
export const token = query({
  args: {},
  handler: async (ctx) => {
    const identity = await verifyAuth(ctx);
    const saved = (await findSettings(ctx, identity.subject))?.figmaToken;
    return saved ? { hint: saved.hint, updatedAt: saved.updatedAt } : null;
  },
});

export const removeToken = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await verifyAuth(ctx);
    const settings = await findSettings(ctx, identity.subject);
    if (!settings?.figmaToken) return;
    await ctx.db.patch(settings._id, {
      figmaToken: undefined,
      updatedAt: Date.now(),
    });
  },
});

export const getTokenForServer = query({
  args: { internalKey: v.string(), ownerId: v.string() },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const settings = await findSettings(ctx, args.ownerId);
    return settings?.figmaToken?.encryptedToken ?? null;
  },
});

export const upsertTokenForServer = mutation({
  args: {
    internalKey: v.string(),
    ownerId: v.string(),
    encryptedToken: v.string(),
    hint: v.string(),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    if (
      args.encryptedToken.length > MAX_TOKEN_PAYLOAD ||
      args.hint.length > MAX_HINT
    ) {
      throw new ConvexError("Token payload too large");
    }
    const settings = await getOrCreateSettings(ctx, args.ownerId);
    const now = Date.now();
    await ctx.db.patch(settings._id, {
      figmaToken: {
        encryptedToken: args.encryptedToken,
        hint: args.hint,
        updatedAt: now,
      },
      updatedAt: now,
    });
  },
});

/** Files of a frame the server read for `userId`, ready for their message. */
export const registerFrame = mutation({
  args: {
    internalKey: v.string(),
    projectId: v.id("projects"),
    userId: v.string(),
    figma: figmaFrame,
    storageIds: v.array(v.id("_storage")),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const project = await getLiveProject(ctx, args.projectId);
    // Checked here too: they may have been removed while Figma answered.
    if (
      !project ||
      !roleAllows(await getProjectRole(ctx, project, args.userId), "edit")
    ) {
      throw new ConvexError("You can view this project but not change it");
    }
    if (
      args.storageIds.length > FIGMA_FRAME_FILES ||
      args.figma.name.length > MAX_FIGMA_NAME_LENGTH
    ) {
      throw new ConvexError("That frame is too large");
    }
    for (const storageId of args.storageIds) {
      await registerUpload(ctx, {
        userId: args.userId,
        projectId: args.projectId,
        storageId,
        figma: args.figma,
      });
    }
  },
});
