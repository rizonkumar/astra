/**
 * "Open local folder" on the dashboard: the browser walks the folder and sends
 * its files here in batches (the same size as a GitHub pull step), with
 * binaries uploaded to storage first. Unlike `convex/github.ts`, these run
 * as the signed-in user because the bytes come from their browser.
 */
import { ConvexError, v, type Infer } from "convex/values";

import { fileKey } from "../src/features/folder-sync/lib/hash";
import { isTemplateId } from "../src/features/templates/catalog";
import type { Id } from "./_generated/dataModel";
import { mutation, type MutationCtx } from "./_generated/server";
import { assertProjectRoom, takeStorage } from "./lib/accountLimits";
import {
  assertValidName,
  deleteTree,
  findChild,
  hasChildren,
} from "./lib/files";
import { verifyAuth, verifyProjectAccess } from "./lib/guards";
import {
  ensureFolder,
  normalizePath,
  resolvePath,
  splitPath,
} from "./lib/paths";
import { claimFileUpload, deleteStoredBlob } from "./lib/uploads";
import { recordVersion } from "./lib/versions";
import { reachMilestone } from "./lib/milestones";
import { cutText } from "./lib/text";

/** Matches the client's batch cap; keeps one call well under Convex limits. */
const MAX_ENTRIES_PER_BATCH = 50;
const MAX_TEXT_CHARS = 800_000;

const entry = v.object({
  path: v.string(),
  content: v.optional(v.string()),
  storageId: v.optional(v.id("_storage")),
});

/**
 * Validates one incoming entry (text or an owned, fresh blob) and finds where
 * it goes: its folder (created on the way) and any file already there.
 */
const resolveEntry = async (
  ctx: MutationCtx,
  ownerId: string,
  projectId: Id<"projects">,
  file: Infer<typeof entry>,
) => {
  const hasContent = file.content !== undefined;
  if (hasContent === Boolean(file.storageId)) {
    throw new ConvexError("Each file needs content or a storage id");
  }
  if (hasContent && file.content!.length > MAX_TEXT_CHARS) {
    throw new ConvexError(`${file.path} is too large to keep as text`);
  }
  if (file.storageId) {
    await claimFileUpload(ctx, ownerId, projectId, file.storageId);
  }
  const { parentPath, name } = splitPath(normalizePath(file.path));
  assertValidName(name);
  const parentId = await ensureFolder(ctx, projectId, parentPath);
  const existing = await findChild(ctx, projectId, parentId, name);
  return { hasContent, parentId, name, existing };
};

/** Creates the empty project a local folder is imported into. */
export const createProject = mutation({
  args: { name: v.string(), template: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const identity = await verifyAuth(ctx);
    const name = cutText(args.name.trim(), 0, 100);
    if (!name) throw new ConvexError("Project name can't be empty");
    await assertProjectRoom(ctx, identity.subject);
    await reachMilestone(ctx, identity.subject, "projectAt");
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
    const { userId, project } = await verifyProjectAccess(ctx, args.projectId);
    if (project.importStatus !== "importing") {
      throw new ConvexError("This project is not importing");
    }
    if (args.entries.length > MAX_ENTRIES_PER_BATCH) {
      throw new ConvexError("Too many files in one batch");
    }

    let grown = 0;
    const now = Date.now();
    for (const file of args.entries) {
      const { parentId, name, existing } = await resolveEntry(
        ctx,
        userId,
        args.projectId,
        file,
      );
      // Stored files were counted as they were claimed.
      grown += (file.content?.length ?? 0) - (existing?.content?.length ?? 0);
      if (existing) {
        if (existing.type === "folder") {
          throw new ConvexError(`${file.path} is already a folder`);
        }
        if (existing.storageId && existing.storageId !== file.storageId) {
          await deleteStoredBlob(ctx, existing.storageId);
        }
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
    await takeStorage(ctx, args.projectId, grown);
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

/**
 * Clears a finished import's "Partial import" note (local folder or GitHub)
 * once the user has read it. A failed or running import keeps its status.
 */
export const dismissNote = mutation({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    const { project } = await verifyProjectAccess(ctx, args.projectId);
    if (project.importStatus !== "completed") return;
    await ctx.db.patch(args.projectId, {
      importStatus: undefined,
      importError: undefined,
    });
  },
});

/** Files changed on disk per call during folder sync (same cap as a batch). */
const MAX_SYNC_CHANGES = MAX_ENTRIES_PER_BATCH;

/**
 * Folder sync ("Sync to folder"): brings files that changed on disk into the
 * project, by path. Text edits are versioned like a user save; `deletes`
 * removes files the user deleted on disk. `expected` says what each file was
 * when the client decided (its content key, null for no file): one that was
 * edited since is skipped, and named in the answer.
 */
export const syncFromDisk = mutation({
  args: {
    projectId: v.id("projects"),
    entries: v.array(entry),
    deletes: v.array(v.string()),
    expected: v.optional(
      v.array(
        v.object({ path: v.string(), key: v.union(v.string(), v.null()) }),
      ),
    ),
  },
  handler: async (ctx, args) => {
    const { userId } = await verifyProjectAccess(ctx, args.projectId, "edit");
    if (args.entries.length + args.deletes.length > MAX_SYNC_CHANGES) {
      throw new ConvexError("Too many changes in one batch");
    }

    const skipped = new Set<string>();
    for (const { path, key } of args.expected ?? []) {
      const file = await resolvePath(ctx, args.projectId, normalizePath(path));
      if (file?.type === "folder") continue;
      const current = file && fileKey(file);
      if (current !== key) skipped.add(path);
    }

    let grown = 0;
    const now = Date.now();
    // First, so a file can take the place of a folder and the other way round.
    for (const raw of args.deletes) {
      if (skipped.has(raw)) continue;
      const existing = await resolvePath(
        ctx,
        args.projectId,
        normalizePath(raw),
      );
      if (existing?.type === "file") await deleteTree(ctx, existing);
    }
    for (const file of args.entries) {
      if (skipped.has(file.path)) continue;
      const { hasContent, parentId, name, existing } = await resolveEntry(
        ctx,
        userId,
        args.projectId,
        file,
      );
      // Stored files were counted as they were claimed.
      grown += (file.content?.length ?? 0) - (existing?.content?.length ?? 0);
      const isFolder = existing?.type === "folder";
      if (isFolder && (await hasChildren(ctx, existing))) {
        throw new ConvexError(`${file.path} is a folder in Flint`);
      }
      if (isFolder) await ctx.db.delete(existing._id);
      else if (existing) {
        if (hasContent && !existing.storageId) {
          if (existing.content === file.content) continue;
          await recordVersion(ctx, existing, file.content!, "user");
        }
        if (existing.storageId && existing.storageId !== file.storageId) {
          await deleteStoredBlob(ctx, existing.storageId);
        }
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
    await takeStorage(ctx, args.projectId, grown);
    await ctx.db.patch(args.projectId, { updatedAt: now });
    return { skipped: [...skipped] };
  },
});
