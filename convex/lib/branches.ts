/**
 * Thread branches: a copy-on-write file layer over a project's main files.
 *
 * A branch stores only the paths it changed (`branchFiles`): new text, a
 * folder it created, or a deletion. Every other path reads through to main,
 * so creating a branch is free and a big project stays fast. The first time
 * a branch touches a path it records main's text there (`baseContent`): the
 * merge base. If main later changes that path too, merging reports a
 * conflict instead of overwriting either side.
 */
import { ConvexError } from "convex/values";

import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { sizeOf, takeBatch } from "./batches";
import { getChildren, hasChildren, touchProject } from "./files";
import { trashTree } from "./fileTrash";
import {
  binaryNotChangeable,
  binaryNotMovable,
  collectTree,
  ensureFolder,
  fail,
  pathDepth,
  resolvePath,
  splitPath,
} from "./paths";
import { fitsInRow } from "./checkpoints";
import { recordVersion } from "./versions";

type Ctx = QueryCtx | MutationCtx;
export type BranchDoc = Doc<"branches">;
export type BranchFile = Doc<"branchFiles">;

/** Most changed paths one branch may hold; keeps merges inside one transaction. */
export const MAX_BRANCH_FILES = 500;
/** Rows read when listing a branch's layer. */
const LIST_LIMIT = MAX_BRANCH_FILES + 50;
/** Undo rows `runPaths` reads: one per run × path, so more than `LIST_LIMIT`. */
const RUN_UNDO_LIMIT = 2000;
const RUN_UNDO_MAX_BYTES = 4 * 1024 * 1024;
const MAX_SLUG = 40;

/** "Add a dark mode toggle!" → "add-a-dark-mode-toggle". */
export const slugify = (text: string) => {
  const slug = text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_SLUG)
    .replace(/-+$/, "");
  return slug || "thread";
};

/** A free "flint/<slug>" name in the project ("-2", "-3" … on a clash). */
export const uniqueBranchName = async (
  ctx: Ctx,
  projectId: Id<"projects">,
  text: string,
) => {
  const base = `flint/${slugify(text.split(/\s+/).slice(0, 6).join(" "))}`;
  for (let n = 1; n < 100; n++) {
    const name = n === 1 ? base : `${base}-${n}`;
    const taken = await ctx.db
      .query("branches")
      .withIndex("by_project_name", (q) =>
        q.eq("projectId", projectId).eq("name", name),
      )
      .first();
    if (!taken) return name;
  }
  return `${base}-${Date.now().toString(36)}`;
};

/** The branch, if it is open and belongs to the project; throws otherwise. */
export const requireOpenBranch = async (
  ctx: Ctx,
  projectId: Id<"projects">,
  branchId: Id<"branches">,
) => {
  const branch = await ctx.db.get(branchId);
  if (!branch || branch.projectId !== projectId) {
    return fail("This branch no longer exists.");
  }
  if (branch.status !== "open") {
    return fail(
      `This branch was ${branch.status}. Send a new message to start it again.`,
    );
  }
  return branch;
};

export const getEntry = (ctx: Ctx, branchId: Id<"branches">, path: string) =>
  ctx.db
    .query("branchFiles")
    .withIndex("by_branch_path", (q) =>
      q.eq("branchId", branchId).eq("path", path),
    )
    .unique();

/** Every changed path on a branch, sorted by path. */
export const listEntries = (ctx: Ctx, branchId: Id<"branches">) =>
  ctx.db
    .query("branchFiles")
    .withIndex("by_branch_path", (q) => q.eq("branchId", branchId))
    .take(LIST_LIMIT);

/** Layer rows strictly inside folder `path` (index range on the "/" prefix). */
export const entriesUnder = (
  ctx: Ctx,
  branchId: Id<"branches">,
  path: string,
  limit = LIST_LIMIT,
) =>
  ctx.db
    .query("branchFiles")
    .withIndex("by_branch_path", (q) =>
      q
        .eq("branchId", branchId)
        .gt("path", `${path}/`)
        // "0" sorts right after "/", so this bounds the prefix.
        .lt("path", `${path}0`),
    )
    .take(limit);

/** A path as a branch (or main) sees it. */
export interface LayerNode {
  type: "file" | "folder";
  /** Text files only. */
  content?: string;
  /** Binary files only (always from main). */
  storageId?: Id<"_storage">;
  /** The main file behind this path, when there is one. */
  mainFile: Doc<"files"> | null;
  /** The branch's row for this path, when it changed it. */
  entry: BranchFile | null;
}

const fromMain = (file: Doc<"files">): LayerNode => ({
  type: file.type,
  content:
    file.type === "file" && !file.storageId ? (file.content ?? "") : undefined,
  storageId: file.storageId,
  mainFile: file,
  entry: null,
});

/** Whether the branch has anything in the folder at `path`. */
const isFilled = async (
  ctx: Ctx,
  branchId: Id<"branches">,
  path: string,
  /** Main's folder there. */
  folder: Doc<"files"> | null,
): Promise<boolean> => {
  const inside = await entriesUnder(ctx, branchId, path);
  if (inside.some((row) => row.kind !== "deleted")) return true;
  if (!folder) return false;
  const deleted = new Set(inside.map((row) => row.path));
  for (const child of await getChildren(ctx, folder.projectId, folder._id)) {
    const childPath = `${path}/${child.name}`;
    if (!deleted.has(childPath)) return true;
    if (
      child.type === "folder" &&
      (await isFilled(ctx, branchId, childPath, child))
    ) {
      return true;
    }
  }
  return false;
};

/**
 * The file or folder at `path` on the branch (main when `branchId` is
 * undefined), or null when there is none.
 */
export const readNode = async (
  ctx: Ctx,
  projectId: Id<"projects">,
  branchId: Id<"branches"> | undefined,
  path: string,
): Promise<LayerNode | null> => {
  const mainFile = await resolvePath(ctx, projectId, path);
  if (!branchId) return mainFile ? fromMain(mainFile) : null;

  const entry = await getEntry(ctx, branchId, path);
  if (entry?.kind === "deleted") {
    // Filled again since: the folder is there, with only what is in it now.
    const folder = mainFile?.type === "folder" ? mainFile : null;
    return (await isFilled(ctx, branchId, path, folder))
      ? { type: "folder", mainFile: folder, entry }
      : null;
  }
  if (entry?.kind === "file") {
    return { type: "file", content: entry.content ?? "", mainFile, entry };
  }
  if (entry?.kind === "folder") {
    return { type: "folder", mainFile, entry };
  }
  if (mainFile) return fromMain(mainFile);
  // A folder that only exists because the branch put files in it.
  return (await isFilled(ctx, branchId, path, null))
    ? { type: "folder", mainFile: null, entry: null }
    : null;
};

/** Main's text at `path` for a merge base: null when absent, a marker for binaries. */
const BINARY = "\u0000binary";
const mainText = (file: Doc<"files"> | null) => {
  if (!file || file.type !== "file") return null;
  return file.storageId ? BINARY : (file.content ?? "");
};

const TOO_MANY = `A branch can change at most ${MAX_BRANCH_FILES} files. Merge or discard it first.`;

/**
 * Whether a write failed because the branch is full. Part of it is written by
 * then, so callers that go on after an error must let this one through.
 */
export const isBranchFull = (error: unknown) =>
  error instanceof ConvexError && error.data === TOO_MANY;

/** Throws when `rows` may not be all of the branch's: the rest would be lost. */
export const assertWholeLayer = (rows: BranchFile[]) => {
  if (rows.length >= LIST_LIMIT) fail(TOO_MANY);
};

/** Number of changed files (not folders) on the branch, kept on the branch doc. */
export const recount = async (
  ctx: MutationCtx,
  branch: BranchDoc,
  { grew = false } = {},
) => {
  const rows = await listEntries(ctx, branch._id);
  // One change can add many rows (a renamed folder). Refused here, all of it
  // is rolled back.
  if (grew) assertWholeLayer(rows);
  const changes = rows.filter((row) => changeKindOf(row) !== null).length;
  await ctx.db.patch(branch._id, { changes, updatedAt: Date.now() });
};

/** The run (agent reply) a write belongs to, for undoing it later. */
export type BranchRun = Id<"messages"> | null | undefined;

const rowState = (row: NonNullable<Doc<"branchUndo">["prev"]>) => ({
  kind: row.kind,
  content: row.content,
  agentContent: row.agentContent,
  baseExisted: row.baseExisted,
  baseContent: row.baseContent,
  keptIds: row.keptIds,
});

/** Remembers how `path` was before `run` first changed it. */
const recordUndo = async (
  ctx: MutationCtx,
  branch: BranchDoc,
  run: Id<"messages">,
  path: string,
  existing: BranchFile | null,
) => {
  const recorded = await ctx.db
    .query("branchUndo")
    .withIndex("by_message_path", (q) =>
      q.eq("messageId", run).eq("path", path),
    )
    .first();
  if (recorded) return;
  await ctx.db.insert("branchUndo", {
    branchId: branch._id,
    projectId: branch.projectId,
    messageId: run,
    path,
    prev: existing ? rowState(existing) : null,
  });
};

/** The branch's row for `path`, created with main's state as its base. */
const touch = async (
  ctx: MutationCtx,
  branch: BranchDoc,
  path: string,
  kind: BranchFile["kind"],
  run?: BranchRun,
) => {
  const existing = await getEntry(ctx, branch._id, path);
  if (run) await recordUndo(ctx, branch, run, path, existing);
  if (existing) return existing;
  if (branch.changes >= MAX_BRANCH_FILES) {
    fail(TOO_MANY);
  }
  const main = await resolvePath(ctx, branch.projectId, path);
  const base = mainText(main);
  if (base === BINARY) {
    fail(binaryNotChangeable(path));
  }
  const id = await ctx.db.insert("branchFiles", {
    branchId: branch._id,
    projectId: branch.projectId,
    path,
    kind,
    baseExisted: main !== null,
    ...(base !== null && { baseContent: base }),
    updatedAt: Date.now(),
  });
  return (await ctx.db.get(id))!;
};

/** A row that leaves the path exactly as main had it is no change at all. */
const isNoop = (row: BranchFile) => {
  if (row.kind === "file") {
    return row.baseExisted && row.baseContent === (row.content ?? "");
  }
  return row.kind === "deleted" ? !row.baseExisted : row.baseExisted;
};

/** Throws unless every ancestor of `path` is (or can become) a folder. */
const assertParentsAreFolders = async (
  ctx: Ctx,
  branch: BranchDoc,
  path: string,
) => {
  const segments = path.split("/");
  for (let i = 1; i < segments.length; i++) {
    const ancestor = segments.slice(0, i).join("/");
    const node = await readNode(ctx, branch.projectId, branch._id, ancestor);
    if (node?.type === "file") fail(`"${ancestor}" is a file, not a folder`);
    if (!node) return;
  }
};

/**
 * Writes `content` to `path` on the branch. `agent` marks it as the agent's
 * text (the review compares base → agent text; the user's edits are not
 * counted as the agent's).
 */
export const writeBranchFile = async (
  ctx: MutationCtx,
  branch: BranchDoc,
  path: string,
  content: string,
  options: { agent: boolean; run?: BranchRun },
) => {
  await writeRow(ctx, branch, path, content, options);
  await recount(ctx, branch, { grew: true });
};

/** `writeBranchFile` without the recount, for callers that write many paths. */
const writeRow = async (
  ctx: MutationCtx,
  branch: BranchDoc,
  path: string,
  content: string,
  { agent, run }: { agent: boolean; run?: BranchRun },
) => {
  const node = await readNode(ctx, branch.projectId, branch._id, path);
  if (node?.type === "folder") fail(`"${path}" is a folder, not a file`);
  if (!node) await assertParentsAreFolders(ctx, branch, path);
  const existing = node?.entry ?? (await getEntry(ctx, branch._id, path));
  // The row holds the text up to three times. Checked before it is written:
  // `createFiles` goes on with the next file after an error.
  if (
    !fitsInRow(
      content,
      agent ? content : existing?.agentContent,
      existing ? existing.baseContent : node?.content,
    )
  ) {
    fail(
      `"${path}" is too large to change on a branch. Change it in a thread on main.`,
    );
  }
  const row = await touch(ctx, branch, path, "file", run);
  const next: BranchFile = {
    ...row,
    kind: "file",
    content,
    ...(agent && { agentContent: content, keptIds: [] }),
    updatedAt: Date.now(),
  };
  if (isNoop(next)) {
    await ctx.db.delete(row._id);
  } else {
    await ctx.db.replace(row._id, {
      branchId: next.branchId,
      projectId: next.projectId,
      path: next.path,
      kind: next.kind,
      content: next.content,
      agentContent: next.agentContent,
      baseExisted: next.baseExisted,
      baseContent: next.baseContent,
      keptIds: next.keptIds,
      updatedAt: next.updatedAt,
    });
  }
};

/** Creates a folder (and missing parents) on the branch. */
export const createBranchFolder = async (
  ctx: MutationCtx,
  branch: BranchDoc,
  path: string,
  run?: BranchRun,
) => {
  await createFolderRows(ctx, branch, path, run);
  await recount(ctx, branch, { grew: true });
};

/** `createBranchFolder` without the recount. */
const createFolderRows = async (
  ctx: MutationCtx,
  branch: BranchDoc,
  path: string,
  run?: BranchRun,
) => {
  const segments = path.split("/");
  for (let i = 1; i <= segments.length; i++) {
    const folder = segments.slice(0, i).join("/");
    const node = await readNode(ctx, branch.projectId, branch._id, folder);
    if (node?.type === "file") fail(`"${folder}" is a file, not a folder`);
    if (node) continue;
    const row = await touch(ctx, branch, folder, "folder", run);
    await ctx.db.patch(row._id, { kind: "folder", updatedAt: Date.now() });
  }
};

/** Every visible path at or under `path` on the branch, deepest last. */
const visibleTree = async (
  ctx: Ctx,
  branch: BranchDoc,
  path: string,
  node: LayerNode,
) => {
  const nodes = new Map<string, "file" | "folder">([[path, node.type]]);
  if (node.type === "folder") {
    if (node.mainFile?.type === "folder") {
      for (const item of await collectTree(ctx, node.mainFile, path)) {
        nodes.set(item.path, item.file.type);
        if (item.file.storageId) {
          fail(binaryNotMovable(item.path));
        }
      }
    }
    for (const row of await entriesUnder(ctx, branch._id, path)) {
      if (row.kind === "deleted") nodes.delete(row.path);
      else nodes.set(row.path, row.kind);
    }
  } else if (node.storageId) {
    fail(binaryNotMovable(path));
  }
  return [...nodes.entries()]
    .map(([itemPath, type]) => ({ path: itemPath, type }))
    .sort((a, b) => pathDepth(a.path) - pathDepth(b.path));
};

/** Marks one path deleted on the branch (or forgets it if the branch made it). */
const deleteOne = async (
  ctx: MutationCtx,
  branch: BranchDoc,
  path: string,
  run?: BranchRun,
) => {
  const row = await touch(ctx, branch, path, "deleted", run);
  if (!row.baseExisted) {
    await ctx.db.delete(row._id);
    return;
  }
  await ctx.db.patch(row._id, {
    kind: "deleted",
    content: undefined,
    agentContent: undefined,
    keptIds: undefined,
    updatedAt: Date.now(),
  });
};

/** Deletes a file or folder (with everything inside) on the branch. */
export const deleteBranchPath = async (
  ctx: MutationCtx,
  branch: BranchDoc,
  path: string,
  run?: BranchRun,
) => {
  const node = await readNode(ctx, branch.projectId, branch._id, path);
  if (!node) {
    return fail(`"${path}" does not exist. Call listFiles to see the project.`);
  }
  const tree = await visibleTree(ctx, branch, path, node);
  // Files first, then folders deepest first.
  for (const item of [...tree].reverse()) {
    await deleteOne(ctx, branch, item.path, run);
  }
  await recount(ctx, branch, { grew: true });
};

/** Renames a file or folder in place on the branch (delete + add per file). */
export const renameBranchPath = async (
  ctx: MutationCtx,
  branch: BranchDoc,
  path: string,
  newPath: string,
  run?: BranchRun,
) => {
  const node = await readNode(ctx, branch.projectId, branch._id, path);
  if (!node) {
    return fail(`"${path}" does not exist. Call listFiles to see the project.`);
  }
  if (await readNode(ctx, branch.projectId, branch._id, newPath)) {
    fail(`"${newPath}" already exists`);
  }
  const tree = await visibleTree(ctx, branch, path, node);
  for (const item of tree) {
    const target = newPath + item.path.slice(path.length);
    if (item.type === "folder") {
      await createFolderRows(ctx, branch, target, run);
      continue;
    }
    const source = await readNode(ctx, branch.projectId, branch._id, item.path);
    await writeRow(ctx, branch, target, source?.content ?? "", {
      agent: true,
      run,
    });
  }
  for (const item of [...tree].reverse()) {
    await deleteOne(ctx, branch, item.path, run);
  }
  await recount(ctx, branch, { grew: true });
};

/* ──────────────────────────────── Listing ──────────────────────────────── */

/**
 * The branch's changes as the agent's file list needs them: changed paths
 * and deletions to lay over main's listing.
 */
export const layerForListing = async (ctx: Ctx, branchId: Id<"branches">) => {
  const rows = await listEntries(ctx, branchId);
  return rows.map((row) => ({ path: row.path, kind: row.kind }));
};

/* ──────────────────────────────── Merging ──────────────────────────────── */

export type ChangeKind = "added" | "modified" | "deleted";

/** What one layer row does to main. */
export const changeKindOf = (
  row: Pick<BranchFile, "kind" | "baseExisted" | "baseContent">,
): ChangeKind | null => {
  // A folder in the place of a file: that file goes.
  if (row.kind === "folder") {
    return row.baseContent === undefined ? null : "deleted";
  }
  if (row.kind === "deleted") return "deleted";
  return row.baseExisted ? "modified" : "added";
};

/** The branch's side of a path: its text, or null when it deletes it. */
const branchSide = (row: BranchFile) =>
  row.kind === "file" ? (row.content ?? "") : null;

/**
 * What the branch changed here had no text: a folder, or a binary it was told
 * to replace (`resolveConflict`).
 */
const hadNoText = (row: BranchFile) =>
  row.baseExisted && row.baseContent === undefined;

/**
 * Whether main changed `row.path` since the branch first touched it, in a
 * way that differs from what the branch wants there.
 */
export const conflictOf = async (ctx: Ctx, row: BranchFile) => {
  // A folder only takes something away where it replaced a file.
  if (changeKindOf(row) === null) return null;
  const main = await resolvePath(ctx, row.projectId, row.path);
  if (main?.type === "folder") {
    if (row.kind === "folder") return null;
    // The branch deletes a folder that was there when it started: merging
    // removes it only if main has nothing else in it. A file in its place
    // can't go beside what main has.
    if (
      hadNoText(row) &&
      (row.kind === "deleted" ||
        !(await isFilled(ctx, row.branchId, row.path, main)))
    ) {
      return null;
    }
    return { main: null as string | null, folder: true };
  }
  const now = mainText(main);
  if (hadNoText(row) && (now === null || now === BINARY)) return null;
  const base = row.baseExisted ? (row.baseContent ?? "") : null;
  if (now === base || now === branchSide(row)) return null;
  return { main: now === BINARY ? null : now, folder: false };
};

/** Paths where the branch and main both changed the same file. */
export const findConflicts = async (ctx: Ctx, branchId: Id<"branches">) => {
  const conflicts: string[] = [];
  for (const row of await listEntries(ctx, branchId)) {
    if (await conflictOf(ctx, row)) conflicts.push(row.path);
  }
  return conflicts;
};

/**
 * Resolves one conflict: "main" drops the branch's change (the branch takes
 * main's file), "branch" keeps it and moves its base to main now, so the
 * merge writes the branch's text over main's.
 */
export const resolveConflict = async (
  ctx: MutationCtx,
  branch: BranchDoc,
  path: string,
  take: "branch" | "main",
) => {
  const row = await getEntry(ctx, branch._id, path);
  if (!row) return;
  if (take === "main") {
    const main = await resolvePath(ctx, branch.projectId, path);
    if (
      main?.type === "file" &&
      (await isFilled(ctx, branch._id, path, null))
    ) {
      fail(`"${path}" is a folder on this branch. Undo the files in it first.`);
    }
    await ctx.db.delete(row._id);
  } else {
    const main = await resolvePath(ctx, branch.projectId, path);
    if (main?.type === "folder") {
      fail(`"${path}" is a folder on main now; take main's version instead.`);
    }
    const base = mainText(main);
    await ctx.db.patch(row._id, {
      baseExisted: main !== null,
      baseContent: base === null || base === BINARY ? undefined : base,
      updatedAt: Date.now(),
    });
  }
  await recount(ctx, branch);
};

/** Whether main has something of another kind where the branch puts this. */
const isReplaced = (row: BranchFile, main: Doc<"files">) =>
  main.type !== row.kind || main.storageId !== undefined;

/** Writes the branch's text to main the way an agent write does. */
const applyFile = async (
  ctx: MutationCtx,
  projectId: Id<"projects">,
  path: string,
  content: string,
) => {
  const main = await resolvePath(ctx, projectId, path);
  if (main?.type === "file") {
    if (main.content === content) return;
    await recordVersion(ctx, main, content, "agent");
    await ctx.db.patch(main._id, { content, updatedAt: Date.now() });
    return;
  }
  const { parentPath, name } = splitPath(path);
  const parentId = await ensureFolder(ctx, projectId, parentPath);
  const id = await ctx.db.insert("files", {
    projectId,
    parentId,
    name,
    type: "file",
    content,
    updatedAt: Date.now(),
  });
  const created = await ctx.db.get(id);
  if (created) await recordVersion(ctx, created, content, "agent");
};

/** Deletes the layer's rows in pages; returns true once none are left. */
export const deleteEntriesBatch = async (
  ctx: MutationCtx,
  branchId: Id<"branches">,
  limit = 200,
) => {
  const rows = await ctx.db
    .query("branchFiles")
    .withIndex("by_branch_path", (q) => q.eq("branchId", branchId))
    .take(limit);
  await Promise.all(rows.map((row) => ctx.db.delete(row._id)));
  return rows.length < limit;
};

/**
 * Deletes undo records made before `before` (all of them by default) in
 * pages; returns true once none are left.
 */
export const deleteUndoBatch = async (
  ctx: MutationCtx,
  branchId: Id<"branches">,
  before = Number.POSITIVE_INFINITY,
  limit = 200,
) => {
  const rows = await ctx.db
    .query("branchUndo")
    .withIndex("by_branch", (q) =>
      q.eq("branchId", branchId).lt("_creationTime", before),
    )
    .take(limit);
  await Promise.all(rows.map((row) => ctx.db.delete(row._id)));
  return rows.length < limit;
};

/**
 * Puts the branch back as it was before the run `messageId` changed it. For
 * several runs, undo the newest first: each record holds the path's state
 * before its own run. Records older than the branch's current start are
 * ignored. The caller recounts the branch afterwards if any restored a path.
 */
export const undoBranchRun = async (
  ctx: MutationCtx,
  branch: BranchDoc,
  messageId: Id<"messages">,
) => {
  const records = await ctx.db
    .query("branchUndo")
    .withIndex("by_message_path", (q) => q.eq("messageId", messageId))
    .collect();
  let restored = false;
  for (const record of records) {
    if (record.branchId !== branch._id) continue;
    if (record._creationTime >= branch.baseAt) {
      const current = await getEntry(ctx, branch._id, record.path);
      if (record.prev === null) {
        if (current) await ctx.db.delete(current._id);
      } else {
        const row = {
          branchId: branch._id,
          projectId: branch.projectId,
          path: record.path,
          ...record.prev,
          updatedAt: Date.now(),
        };
        if (current) await ctx.db.replace(current._id, row);
        else await ctx.db.insert("branchFiles", row);
      }
      restored = true;
    }
    await ctx.db.delete(record._id);
  }
  return { restored, bytes: sizeOf(records) };
};

/** Bytes of a branch, and of the changes to leave out of it, a fork reads. */
const FORK_BYTES = 5 * 1024 * 1024;

/**
 * A new branch for a forked thread, with the files as `branch` had them
 * before the runs of the messages from `before` on changed them.
 */
export const forkBranch = async (
  ctx: MutationCtx,
  branch: BranchDoc,
  {
    conversationId,
    ownerId,
    before,
  }: {
    conversationId: Id<"conversations">;
    ownerId: string;
    /** `_creationTime` of the first message the fork leaves out. */
    before: number;
  },
) => {
  // Oldest first: the first record of a path has its state before all of them.
  const undo = await takeBatch(
    ctx.db
      .query("branchUndo")
      .withIndex("by_branch", (q) =>
        q
          .eq("branchId", branch._id)
          .gte("_creationTime", Math.max(branch.baseAt, before)),
      ),
    RUN_UNDO_LIMIT,
    FORK_BYTES,
  );
  if (!undo.done) {
    fail("Too much changed since this message. Fork from a later one.");
  }
  const earlier = new Map<string, Doc<"branchUndo">["prev"]>();
  for (const record of undo.batch) {
    if (!earlier.has(record.path)) earlier.set(record.path, record.prev);
  }

  const rows = await takeBatch(
    ctx.db
      .query("branchFiles")
      .withIndex("by_branch_path", (q) => q.eq("branchId", branch._id)),
    LIST_LIMIT,
    FORK_BYTES,
  );
  if (!rows.done) {
    fail("This thread's branch is too large to fork. Merge it first.");
  }
  const states = new Map(rows.batch.map((row) => [row.path, rowState(row)]));
  for (const [path, prev] of earlier) {
    if (prev) states.set(path, rowState(prev));
    else states.delete(path);
  }

  const now = Date.now();
  const branchId = await ctx.db.insert("branches", {
    projectId: branch.projectId,
    ownerId,
    conversationId,
    name: await uniqueBranchName(
      ctx,
      branch.projectId,
      branch.name.replace(/^flint\//, "").replace(/-/g, " "),
    ),
    status: "open",
    baseAt: branch.baseAt,
    changes: [...states.values()].filter((row) => changeKindOf(row) !== null)
      .length,
    updatedAt: now,
  });
  for (const [path, state] of states) {
    await ctx.db.insert("branchFiles", {
      branchId,
      projectId: branch.projectId,
      path,
      ...state,
      updatedAt: now,
    });
  }
  return branchId;
};

/**
 * Gives a copied reply the undo records of the original, so that "Edit from
 * here" works in a fork too. Returns the bytes it read.
 */
export const copyBranchUndo = async (
  ctx: MutationCtx,
  { from, to }: { from: BranchDoc; to: Id<"branches"> },
  messageId: Id<"messages">,
  copyId: Id<"messages">,
) => {
  const records = await ctx.db
    .query("branchUndo")
    .withIndex("by_message_path", (q) => q.eq("messageId", messageId))
    .collect();
  for (const { branchId, projectId, path, prev, _creationTime } of records) {
    if (branchId !== from._id || _creationTime < from.baseAt) continue;
    await ctx.db.insert("branchUndo", {
      branchId: to,
      projectId,
      messageId: copyId,
      path,
      prev,
    });
  }
  return sizeOf(records);
};

/** Paths each run changed on the branch since it last started, by run. */
export const runPaths = async (ctx: Ctx, branch: BranchDoc) => {
  // One undo row per run × path (each carries the file's text), so the cap is
  // its own and byte-bound; when it bites, the newest runs are the ones kept.
  const { page } = await ctx.db
    .query("branchUndo")
    .withIndex("by_branch", (q) =>
      q.eq("branchId", branch._id).gte("_creationTime", branch.baseAt),
    )
    .order("desc")
    .paginate({
      cursor: null,
      numItems: RUN_UNDO_LIMIT,
      maximumBytesRead: RUN_UNDO_MAX_BYTES,
    });
  const byRun: Record<string, string[]> = {};
  for (const record of page.reverse()) {
    (byRun[record.messageId] ??= []).push(record.path);
  }
  return byRun;
};

/**
 * Applies the branch to main in one transaction: deletions (deepest first),
 * then folders and files (shallowest first). Throws when a file conflicts,
 * so nothing is half-applied. Returns the number of files changed on main.
 */
export const mergeBranch = async (ctx: MutationCtx, branch: BranchDoc) => {
  const rows = await listEntries(ctx, branch._id);
  if (rows.length >= LIST_LIMIT) {
    fail("This branch has too many changes to merge at once.");
  }
  const conflicts: string[] = [];
  for (const row of rows) {
    if (await conflictOf(ctx, row)) conflicts.push(row.path);
  }
  if (conflicts.length > 0) {
    throw new ConvexError({
      code: "conflicts",
      message: `${conflicts.length} ${conflicts.length === 1 ? "file was" : "files were"} also changed on main. Resolve the conflicts first.`,
      paths: conflicts,
    });
  }

  // Also what makes room for a file or folder of the same name.
  const deletions = rows
    .filter((row) => row.kind === "deleted" || row.baseExisted)
    .sort((a, b) => pathDepth(b.path) - pathDepth(a.path));
  const writes = rows
    .filter((row) => row.kind !== "deleted")
    .sort((a, b) => pathDepth(a.path) - pathDepth(b.path));

  let changed = 0;
  for (const row of deletions) {
    const main = await resolvePath(ctx, branch.projectId, row.path);
    if (!main) continue;
    // Main may have added files to a folder the branch deleted; keep those.
    if (main.type === "folder" && (await hasChildren(ctx, main))) continue;
    if (row.kind !== "deleted" && !isReplaced(row, main)) continue;
    // An empty folder has nothing to bring back.
    if (main.type === "folder") await ctx.db.delete(main._id);
    else await trashTree(ctx, main);
    // The file that takes its place is counted when it is written.
    if (row.kind !== "file") changed += 1;
  }
  for (const row of writes) {
    if (row.kind === "folder") {
      await ensureFolder(ctx, branch.projectId, row.path);
      continue;
    }
    await applyFile(ctx, branch.projectId, row.path, row.content ?? "");
    changed += 1;
  }

  await deleteEntriesBatch(ctx, branch._id, LIST_LIMIT);
  const now = Date.now();
  await ctx.db.patch(branch._id, {
    status: "merged",
    mergedAt: now,
    changes: 0,
    updatedAt: now,
  });
  if (changed > 0) await touchProject(ctx, branch.projectId, now);
  return changed;
};
