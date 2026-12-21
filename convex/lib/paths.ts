/**
 * Path-based access to a project's file tree ("src/app/page.tsx"), shared by
 * the agent's write functions and checkpoint restores.
 */
import { ConvexError } from "convex/values";

import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { findChild } from "./files";

export type FileDoc = Doc<"files">;

export const fail = (message: string): never => {
  throw new ConvexError(message);
};

/** Normalizes "./src//app/" → "src/app" and rejects traversal. */
export const normalizePath = (raw: string) => {
  const segments = raw
    .trim()
    .replace(/\\/g, "/")
    .split("/")
    .filter((segment) => segment && segment !== ".");

  if (segments.length === 0) fail("Path cannot be empty");
  if (segments.includes(".."))
    fail(`Invalid path "${raw}": ".." is not allowed`);
  return segments.join("/");
};

export const splitPath = (path: string) => {
  const index = path.lastIndexOf("/");
  return index === -1
    ? { parentPath: null, name: path }
    : { parentPath: path.slice(0, index), name: path.slice(index + 1) };
};

export const pathDepth = (path: string) => path.split("/").length;

/** The file or folder at a normalized path: one index lookup per segment. */
export const resolvePath = async (
  ctx: QueryCtx,
  projectId: Id<"projects">,
  path: string,
) => {
  let current: FileDoc | null = null;
  for (const name of path.split("/")) {
    current = await findChild(ctx, projectId, current?._id, name);
    if (!current) return null;
  }
  return current;
};

export const requirePath = async (
  ctx: QueryCtx,
  projectId: Id<"projects">,
  path: string,
  type?: FileDoc["type"],
) => {
  const file = await resolvePath(ctx, projectId, path);
  if (!file) {
    return fail(`"${path}" does not exist. Call listFiles to see the project.`);
  }
  if (type && file.type !== type) {
    return fail(`"${path}" is a ${file.type}, not a ${type}`);
  }
  return file;
};

/**
 * Returns the id of the folder at `path`, creating missing folders.
 * `beforeCreate` runs before each folder is inserted (used for checkpoints).
 */
export const ensureFolder = async (
  ctx: MutationCtx,
  projectId: Id<"projects">,
  path: string | null,
  beforeCreate?: (path: string) => Promise<void>,
): Promise<Id<"files"> | undefined> => {
  if (path === null) return undefined;

  const existing = await resolvePath(ctx, projectId, path);
  if (existing) {
    if (existing.type !== "folder") fail(`"${path}" is a file, not a folder`);
    return existing._id;
  }

  const { parentPath, name } = splitPath(path);
  const parentId = await ensureFolder(ctx, projectId, parentPath, beforeCreate);
  await beforeCreate?.(path);
  return await ctx.db.insert("files", {
    projectId,
    parentId,
    name,
    type: "folder",
    updatedAt: Date.now(),
  });
};

/** A file or folder and everything inside it, each with its path. */
export const collectTree = async (
  ctx: QueryCtx,
  root: FileDoc,
  rootPath: string,
): Promise<{ file: FileDoc; path: string }[]> => {
  const entries = [{ file: root, path: rootPath }];
  if (root.type !== "folder") return entries;

  const children = await ctx.db
    .query("files")
    .withIndex("by_project_parent", (q) =>
      q.eq("projectId", root.projectId).eq("parentId", root._id),
    )
    .collect();
  for (const child of children) {
    entries.push(
      ...(await collectTree(ctx, child, `${rootPath}/${child.name}`)),
    );
  }
  return entries;
};

/**
 * Full slash-separated paths for files of one query, caching folder lookups
 * so each ancestor is read once.
 */
export const createPathResolver = (ctx: QueryCtx | MutationCtx) => {
  const folderPaths = new Map<Id<"files">, Promise<string>>();
  const pathOf = async (file: Doc<"files"> | null): Promise<string> => {
    if (!file) return "";
    if (!file.parentId) return file.name;
    let parentPath = folderPaths.get(file.parentId);
    if (!parentPath) {
      parentPath = ctx.db.get(file.parentId).then(pathOf);
      folderPaths.set(file.parentId, parentPath);
    }
    const resolved = await parentPath;
    return resolved ? `${resolved}/${file.name}` : file.name;
  };
  return pathOf;
};

/** The id of the file (not folder) at a user-supplied path, or null. */
export const fileIdAtPath = async (
  ctx: QueryCtx,
  projectId: Id<"projects">,
  path: string,
) => {
  const file = await resolvePath(ctx, projectId, normalizePath(path));
  return file?.type === "file" ? file._id : null;
};

/** Why the agent can't edit a stored binary. */
export const binaryNotChangeable = (path: string) =>
  `"${path}" is a binary file; the agent can't change it.`;

/** Why the agent can't delete or move a stored binary. */
export const binaryNotMovable = (path: string) =>
  `"${path}" is a binary file; the agent can't delete or move it. Ask the user to do it in the file tree.`;
