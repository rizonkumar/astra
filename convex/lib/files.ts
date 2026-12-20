import { ConvexError } from "convex/values";

import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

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
  const siblings = await getChildren(ctx, projectId, parentId);
  const clash = siblings.find(
    (sibling) => sibling.name === name && sibling._id !== ignoreId,
  );
  if (clash) {
    throw new ConvexError(`A ${clash.type} named "${name}" already exists here`);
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

/** Deletes a file or folder subtree, including any stored binaries. */
export const deleteTree = async (ctx: MutationCtx, file: Doc<"files">) => {
  if (file.type === "folder") {
    const children = await getChildren(ctx, file.projectId, file._id);
    for (const child of children) {
      await deleteTree(ctx, child);
    }
  }
  if (file.storageId) {
    await ctx.storage.delete(file.storageId);
  }
  await ctx.db.delete(file._id);
};

/** Folders first, then files, each alphabetical (natural order). */
export const compareEntries = (a: Doc<"files">, b: Doc<"files">) => {
  if (a.type !== b.type) return a.type === "folder" ? -1 : 1;
  return a.name.localeCompare(b.name, undefined, { numeric: true });
};
