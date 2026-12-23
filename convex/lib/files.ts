import { ConvexError } from "convex/values";

import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { measureSoon } from "./accountLimits";
import { forgetIndexed } from "./codeIndex";
import { deleteUnbackedBlob } from "./uploads";

type Ctx = QueryCtx | MutationCtx;

const INVALID_NAME = /[/\\]/;

/** Rejects names that can't exist in a POSIX file tree. */
export const assertValidName = (name: string) => {
  const trimmed = name.trim();
  if (!trimmed || trimmed === "." || trimmed === "..") {
    throw new ConvexError("Name cannot be empty");
  }
  if (INVALID_NAME.test(trimmed)) {
    throw new ConvexError("Name cannot contain slashes");
  }
  return trimmed;
};

export const getChildren = (
  ctx: Ctx,
  projectId: Id<"projects">,
  parentId: Id<"files"> | undefined,
) =>
  ctx.db
    .query("files")
    .withIndex("by_project_parent", (q) =>
      q.eq("projectId", projectId).eq("parentId", parentId),
    )
    .collect();

/** The file or folder named `name` directly inside `parentId`, if any. */
export const findChild = (
  ctx: Ctx,
  projectId: Id<"projects">,
  parentId: Id<"files"> | undefined,
  name: string,
) =>
  ctx.db
    .query("files")
    .withIndex("by_project_parent_name", (q) =>
      q.eq("projectId", projectId).eq("parentId", parentId).eq("name", name),
    )
    .first();

/**
 * Throws if a sibling (file or folder) already uses `name`. `ignoreId` lets a
 * rename keep its own name.
 */
export const assertUniqueName = async (
  ctx: Ctx,
  projectId: Id<"projects">,
  parentId: Id<"files"> | undefined,
  name: string,
  ignoreId?: Id<"files">,
) => {
  const clash = await findChild(ctx, projectId, parentId, name);
  if (clash && clash._id !== ignoreId) {
    throw new ConvexError(
      `A ${clash.type} named "${name}" already exists here`,
    );
  }
};

/** Ensures `parentId` is a folder in the same project. */
export const assertParentFolder = async (
  ctx: Ctx,
  projectId: Id<"projects">,
  parentId: Id<"files"> | undefined,
) => {
  if (!parentId) return;
  const parent = await ctx.db.get(parentId);
  if (!parent || parent.projectId !== projectId || parent.type !== "folder") {
    throw new ConvexError("Parent folder not found");
  }
};

export const touchProject = (
  ctx: MutationCtx,
  projectId: Id<"projects">,
  now = Date.now(),
) => ctx.db.patch(projectId, { updatedAt: now });

/**
 * Deletes a file or folder subtree, including any stored binaries. The saved
 * versions go in the background: together they can be too much to read at once.
 */
export const deleteTree = async (ctx: MutationCtx, file: Doc<"files">) => {
  const fileIds: Id<"files">[] = [];
  const deleted: Id<"files">[] = [];
  await deleteRows(ctx, file, fileIds, deleted);
  await measureSoon(ctx, file.projectId);
  await forgetIndexed(ctx, file.projectId, deleted);
  if (fileIds.length > 0) {
    await ctx.scheduler.runAfter(0, internal.history.purgeVersions, {
      fileIds,
    });
  }
};

/** Deletes the subtree's rows; collects the files that have saved versions. */
const deleteRows = async (
  ctx: MutationCtx,
  file: Doc<"files">,
  versioned: Id<"files">[],
  deleted: Id<"files">[],
) => {
  if (file.type === "file") deleted.push(file._id);
  if (file.type === "folder") {
    const children = await getChildren(ctx, file.projectId, file._id);
    for (const child of children) {
      await deleteRows(ctx, child, versioned, deleted);
    }
  }
  const version = await ctx.db
    .query("fileVersions")
    .withIndex("by_file_created", (q) => q.eq("fileId", file._id))
    .first();
  if (version) versioned.push(file._id);
  await ctx.db.delete(file._id);
  if (file.storageId) await deleteUnbackedBlob(ctx, file.storageId);
};

/**
 * Deletes one batch of a project's files (and stored binaries), bounded by
 * bytes read so large text files can't blow the function read limit. Returns
 * true once the project has no files left.
 */
export const deleteProjectFilesBatch = async (
  ctx: MutationCtx,
  projectId: Id<"projects">,
) => {
  const { page, isDone } = await ctx.db
    .query("files")
    .withIndex("by_project", (q) => q.eq("projectId", projectId))
    .paginate({
      cursor: null,
      numItems: 500,
      maximumBytesRead: 4 * 1024 * 1024,
    });
  for (const file of page) {
    await ctx.db.delete(file._id);
    if (file.storageId) await deleteUnbackedBlob(ctx, file.storageId);
  }
  return isDone;
};

/** `deleteProjectFilesBatch` for the project's deleted files. */
export const deleteTrashedFilesBatch = async (
  ctx: MutationCtx,
  projectId: Id<"projects">,
) => {
  const { page, isDone } = await ctx.db
    .query("trashedFiles")
    .withIndex("by_project", (q) => q.eq("projectId", projectId))
    .paginate({
      cursor: null,
      numItems: 500,
      maximumBytesRead: 4 * 1024 * 1024,
    });
  for (const file of page) {
    await ctx.db.delete(file._id);
    if (file.storageId) await deleteUnbackedBlob(ctx, file.storageId);
  }
  return isDone;
};

/**
 * A file or folder as listings show it: no content and no `updatedAt`, so a
 * save leaves its folder's listing unchanged and subscribers get no update.
 */
export type FileEntry = Pick<
  Doc<"files">,
  "_id" | "projectId" | "parentId" | "name" | "type" | "storageId"
>;

export const toFileEntry = ({
  _id,
  projectId,
  parentId,
  name,
  type,
  storageId,
}: Doc<"files">): FileEntry => ({
  _id,
  projectId,
  parentId,
  name,
  type,
  storageId,
});

/** Folders first, then files, each alphabetical (natural order). */
export const compareEntries = (a: Doc<"files">, b: Doc<"files">) => {
  if (a.type !== b.type) return a.type === "folder" ? -1 : 1;
  return a.name.localeCompare(b.name, undefined, { numeric: true });
};

/** Whether a folder has at least one child. */
export const hasChildren = async (ctx: QueryCtx, folder: Doc<"files">) =>
  (await ctx.db
    .query("files")
    .withIndex("by_project_parent", (q) =>
      q.eq("projectId", folder.projectId).eq("parentId", folder._id),
    )
    .first()) !== null;
