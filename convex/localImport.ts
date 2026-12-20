/**
 * "Open local folder" on the dashboard: the browser walks the folder and sends
 * its files here in batches (the same size as a GitHub pull step), with
 * binaries uploaded to storage first. Unlike `convex/github.ts`, these run
 * as the signed-in user because the bytes come from their browser.
 */
import { ConvexError, v } from "convex/values";

import { isTemplateId } from "../src/features/templates/catalog";
import { mutation } from "./_generated/server";
import { assertValidName, findChild } from "./lib/files";
import { verifyAuth, verifyProjectAccess } from "./lib/guards";
import { ensureFolder, normalizePath, splitPath } from "./lib/paths";

/** Matches the client's batch cap; keeps one call well under Convex limits. */
const MAX_ENTRIES_PER_BATCH = 50;
const MAX_TEXT_CHARS = 800_000;

const entry = v.object({
  path: v.string(),
  content: v.optional(v.string()),
  storageId: v.optional(v.id("_storage")),
});

/** Creates the empty project a local folder is imported into. */
export const createProject = mutation({
  args: { name: v.string(), template: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const identity = await verifyAuth(ctx);
    const name = args.name.trim().slice(0, 100);
    if (!name) throw new ConvexError("Project name cannot be empty");
    return await ctx.db.insert("projects", {
      name,
      ownerId: identity.subject,
      importStatus: "importing",
      template:
        args.template && isTemplateId(args.template)
          ? args.template
          : undefined,
      updatedAt: Date.now(),
    });
  },
});

/** Writes one batch of files (creating folders on the way). */
export const writeBatch = mutation({
  args: { projectId: v.id("projects"), entries: v.array(entry) },
  handler: async (ctx, args) => {
    const { project } = await verifyProjectAccess(ctx, args.projectId);
    if (project.importStatus !== "importing") {
      throw new ConvexError("This project is not importing");
    }
    if (args.entries.length > MAX_ENTRIES_PER_BATCH) {
      throw new ConvexError("Too many files in one batch");
    }

    const now = Date.now();
    for (const file of args.entries) {
      const hasContent = file.content !== undefined;
      if (hasContent === Boolean(file.storageId)) {
        throw new ConvexError("Each file needs content or a storage id");
      }
      if (hasContent && file.content!.length > MAX_TEXT_CHARS) {
        throw new ConvexError(`${file.path} is too large to keep as text`);
      }
      const { parentPath, name } = splitPath(normalizePath(file.path));
      assertValidName(name);
      const parentId = await ensureFolder(ctx, args.projectId, parentPath);
      const existing = await findChild(ctx, args.projectId, parentId, name);
      if (existing) {
        if (existing.type === "folder") {
          throw new ConvexError(`${file.path} is already a folder`);
        }
        if (existing.storageId) await ctx.storage.delete(existing.storageId);
        await ctx.db.patch(existing._id, {
          content: file.content,
          storageId: file.storageId,
          updatedAt: now,
        });
        continue;
      }
      await ctx.db.insert("files", {
        projectId: args.projectId,
        parentId,
        name,
        type: "file",
        content: file.content,
        storageId: file.storageId,
        updatedAt: now,
      });
    }
    await ctx.db.patch(args.projectId, { updatedAt: now });
  },
});

/**
 * Ends an import. `skipped` becomes the "Partial import" note when files
 * were left out; a clean import clears the status so the stack icon shows.
 */
export const finish = mutation({
  args: { projectId: v.id("projects"), skipped: v.optional(v.string()) },
  handler: async (ctx, args) => {
    await verifyProjectAccess(ctx, args.projectId);
    await ctx.db.patch(args.projectId, {
      importStatus: args.skipped ? "completed" : undefined,
      importError: args.skipped,
      updatedAt: Date.now(),
    });
  },
});
