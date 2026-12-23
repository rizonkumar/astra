/**
 * Deleted files and folders, kept for 30 days. Their rows move out of `files`
 * into `trashedFiles`, so nothing that reads a project's files can see them.
 * `fileTrash` has one row per deletion, the thing that is listed and restored.
 */
import { ConvexError } from "convex/values";

import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { measureSoon } from "./accountLimits";
import { sizeOf } from "./batches";
import { forgetIndexed } from "./codeIndex";
import { findChild, getChildren } from "./files";
import { createPathResolver, pathDepth, splitPath } from "./paths";

type TrashedFile = Doc<"trashedFiles">;

/**
 * What a group action may still read and write in this transaction, well
 * under Convex's limits. The first file or folder is let through whatever its
 * size (`used` is false), as it would be on its own.
 */
export interface Budget {
  rows: number;
  bytes: number;
  used: boolean;
}

export const createBudget = (rows = 1000, bytes = 4 * 1024 * 1024): Budget => ({
  rows,
  bytes,
  used: false,
});

export const isSpent = ({ rows, bytes }: Budget) => rows <= 0 || bytes <= 0;

export const spend = (budget: Budget, row: unknown) => {
  budget.rows -= 1;
  budget.bytes -= sizeOf(row);
};

interface TreeRow {
  file: Doc<"files">;
  path: string;
}

/** A file or folder with everything inside; null when it is over `budget`. */
const collectWithin = async (
  ctx: MutationCtx,
  root: Doc<"files">,
  rootPath: string,
  budget?: Budget,
) => {
  const rows: TreeRow[] = [{ file: root, path: rootPath }];
  const limited = budget?.used === true;
  if (budget) spend(budget, root);
  // Grows while it is walked: each folder adds what is inside it.
  for (const { file, path } of rows) {
    if (file.type !== "folder") continue;
    if (!budget) {
      for (const child of await getChildren(ctx, file.projectId, file._id)) {
        rows.push({ file: child, path: `${path}/${child.name}` });
      }
      continue;
    }
    const children = ctx.db
      .query("files")
      .withIndex("by_project_parent", (q) =>
        q.eq("projectId", file.projectId).eq("parentId", file._id),
      );
    for await (const child of children) {
      spend(budget, child);
      if (limited && isSpent(budget)) return null;
      rows.push({ file: child, path: `${path}/${child.name}` });
    }
  }
  if (budget) budget.used = true;
  return rows;
};

/** Moves a file or folder, with everything inside, out of the project. */
export const trashTree = async (
  ctx: MutationCtx,
  root: Doc<"files">,
  deletedBy?: string,
  messageId?: Id<"messages">,
) => {
  const rootPath = await createPathResolver(ctx)(root);
  const rows = await collectWithin(ctx, root, rootPath);
  return await trashRows(ctx, root, rows!, deletedBy, messageId);
};

/**
 * `trashTree` for one of several, or null, with nothing changed, when it no
 * longer fits in `budget` and needs a transaction of its own.
 */
export const trashWithin = async (
  ctx: MutationCtx,
  root: Doc<"files">,
  budget: Budget,
) => {
  const rootPath = await createPathResolver(ctx)(root);
  const rows = await collectWithin(ctx, root, rootPath, budget);
  return rows && (await trashRows(ctx, root, rows));
};

const trashRows = async (
  ctx: MutationCtx,
  root: Doc<"files">,
  rows: TreeRow[],
  deletedBy?: string,
  messageId?: Id<"messages">,
) => {
  const project = await ctx.db.get(root.projectId);
  if (!project) throw new ConvexError("Project not found");

  const trashId = await ctx.db.insert("fileTrash", {
    projectId: root.projectId,
    ownerId: project.ownerId,
    deletedBy:
      deletedBy ??
      (await ctx.auth.getUserIdentity())?.subject ??
      project.ownerId,
    deletedAt: Date.now(),
    path: rows[0].path,
    name: root.name,
    type: root.type,
    messageId,
  });

  for (const { file, path } of rows) {
    await ctx.db.insert("trashedFiles", {
      trashId,
      projectId: file.projectId,
      originalId: file._id,
      originalParentId: file.parentId,
      path,
      name: file.name,
      type: file.type,
      content: file.content,
      storageId: file.storageId,
      updatedAt: file.updatedAt,
    });
    await ctx.db.delete(file._id);
  }
  await forgetIndexed(
    ctx,
    root.projectId,
    rows.flatMap(({ file }) => (file.type === "file" ? [file._id] : [])),
  );
  return trashId;
};

/** "notes (restored).md", then "notes (restored 2).md". */
export const restoredName = (name: string, attempt: number) => {
  const dot = name.lastIndexOf(".");
  const [stem, extension] =
    dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
  return `${stem} (restored${attempt > 1 ? ` ${attempt}` : ""})${extension}`;
};

const freeName = async (
  ctx: MutationCtx,
  projectId: Id<"projects">,
  parentId: Id<"files"> | undefined,
  name: string,
) => {
  let free = name;
  for (
    let attempt = 1;
    await findChild(ctx, projectId, parentId, free);
    attempt++
  ) {
    free = restoredName(name, attempt);
  }
  return free;
};

/**
 * The folder at `path`, made again where it is gone. A file that has taken a
 * folder's name stays; the folder comes back beside it.
 */
const folderFor = async (
  ctx: MutationCtx,
  projectId: Id<"projects">,
  path: string | null,
  exact: boolean,
) => {
  let parentId: Id<"files"> | undefined;
  for (const segment of path?.split("/") ?? []) {
    let name = segment;
    let found = await findChild(ctx, projectId, parentId, name);
    for (let attempt = 1; found && found.type !== "folder"; attempt++) {
      if (exact) throw new ConvexError(`"${path}" is taken now.`);
      name = restoredName(segment, attempt);
      found = await findChild(ctx, projectId, parentId, name);
    }
    parentId =
      found?._id ??
      (await ctx.db.insert("files", {
        projectId,
        parentId,
        name,
        type: "folder",
        updatedAt: Date.now(),
      }));
  }
  return parentId;
};

const insertRow = (
  ctx: MutationCtx,
  row: TrashedFile,
  parentId: Id<"files"> | undefined,
  name: string,
) =>
  ctx.db.insert("files", {
    projectId: row.projectId,
    parentId,
    name,
    type: row.type,
    content: row.content,
    storageId: row.storageId,
    updatedAt: row.updatedAt,
  });

interface Move {
  from: Id<"files">;
  to: Id<"files">;
}

/** A restored file has a new id; its saved versions follow in the background. */
const moveHistory = async (ctx: MutationCtx, moves: Move[]) => {
  if (moves.length > 0) {
    await ctx.scheduler.runAfter(0, internal.history.moveVersions, { moves });
  }
};

const entryRows = (ctx: MutationCtx, trashId: Id<"fileTrash">) =>
  ctx.db
    .query("trashedFiles")
    .withIndex("by_trash", (q) => q.eq("trashId", trashId));

/**
 * Puts a deletion back where it was. A name taken since gets "(restored)",
 * or with `exact` the restore is refused.
 */
export const restoreEntry = async (
  ctx: MutationCtx,
  entry: Doc<"fileTrash">,
  { exact = false } = {},
) => {
  const rows = await entryRows(ctx, entry._id).collect();
  return await restoreRows(ctx, entry, rows, exact);
};

/**
 * `restoreEntry` for one of several, or null, with nothing changed, when it
 * no longer fits in `budget`.
 */
export const restoreWithin = async (
  ctx: MutationCtx,
  entry: Doc<"fileTrash">,
  budget: Budget,
) => {
  const rows: TrashedFile[] = [];
  for await (const row of entryRows(ctx, entry._id)) {
    spend(budget, row);
    if (budget.used && isSpent(budget)) return null;
    rows.push(row);
  }
  budget.used = true;
  return await restoreRows(ctx, entry, rows, false);
};

const restoreRows = async (
  ctx: MutationCtx,
  entry: Doc<"fileTrash">,
  rows: TrashedFile[],
  exact: boolean,
) => {
  rows.sort((a, b) => pathDepth(a.path) - pathDepth(b.path));

  const ids = new Map<Id<"files">, Id<"files">>();
  let restored = entry.name;
  for (const row of rows) {
    let parentId = row.originalParentId && ids.get(row.originalParentId);
    let name = row.name;
    // The top of what is left: the deletion's own root, or what was inside a
    // folder that a revert has since taken back out of the trash.
    if (!parentId) {
      const { parentPath } = splitPath(row.path);
      parentId = await folderFor(ctx, entry.projectId, parentPath, exact);
      name = await freeName(ctx, entry.projectId, parentId, row.name);
      if (exact && name !== row.name) {
        throw new ConvexError(`"${row.path}" is taken now.`);
      }
      if (row.path === entry.path) restored = name;
    }
    ids.set(row.originalId, await insertRow(ctx, row, parentId, name));
    await ctx.db.delete(row._id);
  }
  await ctx.db.delete(entry._id);
  await moveHistory(
    ctx,
    rows
      .filter((row) => row.type === "file")
      .map((row) => ({ from: row.originalId, to: ids.get(row.originalId)! })),
  );
  return { name: restored };
};

/** The newest thing at `path` that the run of `messageId` deleted. */
const deletedByRun = async (
  ctx: MutationCtx,
  projectId: Id<"projects">,
  path: string,
  messageId: Id<"messages">,
) => {
  const rows = ctx.db
    .query("trashedFiles")
    .withIndex("by_project_path", (q) =>
      q.eq("projectId", projectId).eq("path", path),
    )
    .order("desc");
  for await (const row of rows) {
    const entry = await ctx.db.get(row.trashId);
    if (entry?.messageId === messageId) return row;
  }
  return null;
};

/**
 * Takes what a run deleted at `path` back out of the trash, for a revert of
 * that run: the file keeps its history. What anyone else deleted stays there.
 * Returns the new file's id, or null when there is nothing of that kind.
 */
export const takeFromTrash = async (
  ctx: MutationCtx,
  projectId: Id<"projects">,
  path: string,
  type: TrashedFile["type"],
  parentId: Id<"files"> | undefined,
  messageId: Id<"messages">,
  content?: string,
) => {
  const row = await deletedByRun(ctx, projectId, path, messageId);
  if (!row || row.type !== type || row.storageId) return null;

  let id: Id<"files"> | null = null;
  if (type === "file") {
    const { name } = splitPath(path);
    id = await insertRow(ctx, { ...row, content }, parentId, name);
    await ctx.db.patch(id, { updatedAt: Date.now() });
    await moveHistory(ctx, [{ from: row.originalId, to: id }]);
  }
  await ctx.db.delete(row._id);
  if (!(await entryRows(ctx, row.trashId).first())) {
    await ctx.db.delete(row.trashId);
  }
  return id;
};

/** Removes a deletion for good: off the list now, its contents right after. */
export const removeEntry = async (
  ctx: MutationCtx,
  entry: Doc<"fileTrash">,
) => {
  await ctx.db.delete(entry._id);
  await ctx.scheduler.runAfter(0, internal.trash.removeFileRows, {
    trashId: entry._id,
  });
  await measureSoon(ctx, entry.projectId);
};
