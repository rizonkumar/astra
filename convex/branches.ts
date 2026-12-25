/**
 * Thread branches for the signed-in user: review a branch's diff against
 * main hunk by hunk, resolve conflicts, merge it to main or discard it, and
 * view or edit it in the editor. The layer itself is `lib/branches.ts`.
 */
import { paginationOptsValidator } from "convex/server";
import { ConvexError, v } from "convex/values";

import { diffLines, diffStats, splitLines } from "../src/lib/diff";
import {
  countHunks,
  diffVersion,
  EDITED_MESSAGE,
  isOpen,
  locateHunks,
  runHunks,
  undoInText,
} from "../src/lib/review";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  internalMutation,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import {
  assertWholeLayer,
  changeKindOf,
  conflictOf,
  deleteEntriesBatch,
  deleteUndoBatch,
  getEntry,
  listEntries,
  mergeBranch,
  readNode,
  resolveConflict,
  runPaths,
  writeBranchFile,
  type BranchFile,
} from "./lib/branches";
import {
  getLiveProject,
  getLiveThread,
  validateInternalKey,
  verifyProjectAccess,
  type ProjectNeed,
} from "./lib/guards";
import { createPathResolver, fileIdAtPath, normalizePath } from "./lib/paths";
import {
  ALREADY_REVIEWED,
  capped,
  MAX_REVIEW_CHARS,
  MAX_STATS_CHARS,
} from "./lib/reviewLimits";
import { branchRowState, fingerprint, saveRevert } from "./lib/revertUndo";
import { branchPullRequest } from "./schema";
import { mergeTexts } from "../src/lib/merge";

/** Rows also hold the text of main and of the agent, so pages are bounded. */
const LAYER_PAGE_BYTES = 4 * 1024 * 1024;

const findBranch = async (
  ctx: QueryCtx,
  branchId: Id<"branches">,
  need: ProjectNeed = "view",
) => {
  const branch = await ctx.db.get(branchId);
  if (!branch) return null;
  await verifyProjectAccess(ctx, branch.projectId, need);
  return branch;
};

const requireBranch = async (
  ctx: QueryCtx,
  branchId: Id<"branches">,
  need: ProjectNeed = "view",
) => {
  const branch = await findBranch(ctx, branchId, need);
  if (!branch) throw new ConvexError("This branch no longer exists.");
  return branch;
};

const requireOpen = async (ctx: QueryCtx, branchId: Id<"branches">) => {
  const branch = await requireBranch(ctx, branchId, "edit");
  if (branch.status !== "open") {
    throw new ConvexError(`This branch was already ${branch.status}.`);
  }
  return branch;
};

/** Whether the branch's thread has a run going (merging then would race it). */
const isRunning = async (ctx: QueryCtx, branch: Doc<"branches">) => {
  if (!branch.conversationId) return false;
  const conversation = await ctx.db.get(branch.conversationId);
  return conversation?.status === "processing";
};

const assertIdle = async (ctx: QueryCtx, branch: Doc<"branches">) => {
  if (await isRunning(ctx, branch)) {
    throw new ConvexError(
      "The agent is still working on this branch. Stop it or wait for it to finish first.",
    );
  }
};

/** The row's sides for review: base (main when touched) → agent → now. */
const sidesOf = (row: BranchFile) => ({
  before: row.baseExisted ? (row.baseContent ?? "") : undefined,
  final:
    row.kind === "file" ? (row.agentContent ?? row.content ?? "") : undefined,
  after: row.kind === "file" ? (row.content ?? "") : undefined,
});

/** The row's review hunks, or null when it can't be reviewed hunk by hunk. */
const hunksOf = (row: BranchFile) => {
  const { before, final, after } = sidesOf(row);
  if (final === undefined || after === undefined) return null;
  if ((before ?? "").length + final.length + after.length > MAX_REVIEW_CHARS) {
    return null;
  }
  return locateHunks(
    runHunks(before ?? "", final),
    final,
    after,
    row.keptIds ?? [],
  );
};

/* ──────────────────────────────── Queries ──────────────────────────────── */

const summary = (branch: Doc<"branches">) => ({
  _id: branch._id,
  projectId: branch.projectId,
  conversationId: branch.conversationId ?? null,
  name: branch.name,
  status: branch.status,
  changes: branch.changes,
  baseAt: branch.baseAt,
  updatedAt: branch.updatedAt,
  mergedAt: branch.mergedAt ?? null,
  pr: branch.pr ?? null,
});

/** A thread's branch, or null for main-line threads. */
export const forConversation = query({
  args: { conversationId: v.id("conversations") },
  handler: async (ctx, args) => {
    const conversation = await ctx.db.get(args.conversationId);
    if (!conversation?.branchId) return null;
    const branch = await findBranch(ctx, conversation.branchId);
    return branch ? summary(branch) : null;
  },
});

/**
 * For a branch thread's timeline: the files each run changed on the branch
 * (that still differ from main), by reply id.
 */
export const runChanges = query({
  args: { conversationId: v.id("conversations") },
  handler: async (ctx, args) => {
    const conversation = await ctx.db.get(args.conversationId);
    if (!conversation?.branchId) return null;
    const branch = await findBranch(ctx, conversation.branchId);
    if (!branch || branch.status !== "open") return null;
    const byRun = await runPaths(ctx, branch);
    const result: Record<
      string,
      { path: string; kind: "added" | "modified" | "deleted" }[]
    > = {};
    // The same path is often touched by several runs: look each one up once.
    const kinds = new Map<string, ReturnType<typeof changeKindOf>>();
    for (const path of new Set(Object.values(byRun).flat())) {
      const row = await getEntry(ctx, branch._id, path);
      kinds.set(path, row ? changeKindOf(row) : null);
    }
    for (const [messageId, paths] of Object.entries(byRun)) {
      const files = [];
      for (const path of paths) {
        const kind = kinds.get(path);
        if (kind) files.push({ path, kind });
      }
      if (files.length > 0) result[messageId] = files;
    }
    return { branch: summary(branch), byRun: result };
  },
});

/**
 * One page of a branch's changed paths with their text, for running a
 * command against the branch: laid over main's files, they are the project as
 * the branch sees it.
 */
export const layer = query({
  args: {
    branchId: v.id("branches"),
    paginationOpts: paginationOptsValidator,
    /** Watched by a preview: a branch that closes is empty instead of an error. */
    live: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const branch = args.live
      ? await findBranch(ctx, args.branchId)
      : await requireBranch(ctx, args.branchId);
    if (args.live && branch?.status !== "open") {
      return { page: [], isDone: true, continueCursor: "" };
    }
    if (!branch) throw new ConvexError("Branch not found");
    if (branch.status !== "open") {
      throw new ConvexError(`This branch was ${branch.status}.`);
    }
    const { page, isDone, continueCursor } = await ctx.db
      .query("branchFiles")
      .withIndex("by_branch_path", (q) => q.eq("branchId", args.branchId))
      .paginate({ ...args.paginationOpts, maximumBytesRead: LAYER_PAGE_BYTES });
    return {
      page: page.map(({ path, kind, content }) => ({ path, kind, content })),
      isDone,
      continueCursor,
    };
  },
});

export const get = query({
  args: { branchId: v.id("branches") },
  handler: async (ctx, args) => {
    const branch = await findBranch(ctx, args.branchId);
    return branch ? summary(branch) : null;
  },
});

/** A project's open branches, newest first, for the editor's branch picker. */
export const listOpen = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    await verifyProjectAccess(ctx, args.projectId, "view");
    const branches = await ctx.db
      .query("branches")
      .withIndex("by_project_status", (q) =>
        q.eq("projectId", args.projectId).eq("status", "open"),
      )
      .order("desc")
      .take(50);
    // A deleted thread's branch waits with it.
    const threads = await Promise.all(
      branches.map(({ conversationId }) =>
        conversationId ? getLiveThread(ctx, conversationId) : null,
      ),
    );
    return branches
      .filter(({ conversationId }, index) => !conversationId || threads[index])
      .map(summary);
  },
});

/**
 * The branch's diff against main, file by file: what kind of change, its
 * line counts and hunks, and whether main changed the file too (a conflict).
 */
export const changes = query({
  args: { branchId: v.id("branches") },
  handler: async (ctx, args) => {
    const branch = await findBranch(ctx, args.branchId);
    if (!branch) return null;
    const rows = await listEntries(ctx, branch._id);
    const files = [];
    for (const row of rows) {
      const kind = changeKindOf(row);
      if (!kind) continue;
      const { before, final, after } = sidesOf(row);
      const stats =
        (before?.length ?? 0) + (after?.length ?? 0) > MAX_STATS_CHARS
          ? null
          : diffStats(diffLines(splitLines(before), splitLines(after)));
      const hunks = hunksOf(row);
      files.push({
        path: row.path,
        kind,
        added: stats?.added ?? null,
        removed: stats?.removed ?? null,
        hunks: hunks
          ? countHunks(hunks)
          : { pending: kind === "modified" ? null : 1, kept: 0, undone: 0 },
        conflict: (await conflictOf(ctx, row)) !== null,
        /** Changes whenever the file's diff does. */
        version: diffVersion(before, final),
      });
    }
    return {
      branch: summary(branch),
      running: await isRunning(ctx, branch),
      files,
    };
  },
});

/** One file's diff on the branch, shaped like `checkpoints.getDiff`. */
export const fileDiff = query({
  args: { branchId: v.id("branches"), path: v.string() },
  handler: async (ctx, args) => {
    const branch = await findBranch(ctx, args.branchId);
    if (!branch) return null;
    const row = await getEntry(ctx, branch._id, normalizePath(args.path));
    if (!row) return null;
    const { before, final, after } = sidesOf(row);
    const hunks = hunksOf(row);
    const counts = hunks ? countHunks(hunks) : null;
    const b = capped(before);
    const f = capped(final);
    const a = capped(after);
    return {
      path: row.path,
      status:
        counts && counts.pending === 0 && counts.kept + counts.undone > 0
          ? ("accepted" as const)
          : ("pending" as const),
      existedBefore: row.baseExisted,
      before: b.text,
      final: f.text,
      after: a.text,
      keptIds: row.keptIds ?? [],
      kept: counts?.kept ?? 0,
      undone: counts?.undone ?? 0,
      running: await isRunning(ctx, branch),
      truncated: b.truncated || f.truncated || a.truncated,
    };
  },
});

/** The three sides of a conflicting file, for the side-by-side view. */
export const conflictFile = query({
  args: { branchId: v.id("branches"), path: v.string() },
  handler: async (ctx, args) => {
    const branch = await findBranch(ctx, args.branchId);
    if (!branch) return null;
    const row = await getEntry(ctx, branch._id, normalizePath(args.path));
    if (!row) return null;
    const conflict = await conflictOf(ctx, row);
    const base = capped(row.baseExisted ? (row.baseContent ?? "") : undefined);
    const main = capped(conflict?.main ?? undefined);
    const mine = capped(row.kind === "file" ? (row.content ?? "") : undefined);
    return {
      path: row.path,
      conflict: conflict !== null,
      mainIsFolder: conflict?.folder ?? false,
      base: base.text,
      main: main.text,
      branch: mine.text,
      /** Some text was left out, so the sides can't be merged from here. */
      truncated: base.truncated || main.truncated || mine.truncated,
    };
  },
});

/**
 * A main file as the branch sees it, for the editor: the file doc with the
 * branch's text, or null when the branch deleted it.
 */
export const fileOnBranch = query({
  args: { branchId: v.id("branches"), fileId: v.id("files") },
  handler: async (ctx, args) => {
    const branch = await findBranch(ctx, args.branchId);
    const file = await ctx.db.get(args.fileId);
    if (!branch || !file || file.projectId !== branch.projectId) return null;
    const path = await pathOf(ctx, file);
    const node = await readNode(ctx, branch.projectId, branch._id, path);
    // Gone there, or a folder has taken its name.
    if (node?.type !== file.type) return null;
    return {
      ...file,
      content: node.entry ? node.content : file.content,
      path,
      onBranch: node.entry !== null,
    };
  },
});

/**
 * A text file on the branch by path, for files main doesn't have (the branch
 * added them) and so have no file id to open in the editor. Null when the
 * path isn't a text file on the branch.
 */
export const fileAtPath = query({
  args: { branchId: v.id("branches"), path: v.string() },
  handler: async (ctx, args) => {
    const branch = await findBranch(ctx, args.branchId);
    if (!branch) return null;
    const path = normalizePath(args.path);
    const node = await readNode(ctx, branch.projectId, branch._id, path);
    if (node?.type !== "file") return null;
    if (!node.entry && node.mainFile?.storageId) return null;
    return {
      path,
      name: path.slice(path.lastIndexOf("/") + 1),
      content: node.content ?? "",
      status: branch.status,
    };
  },
});

const pathOf = (ctx: QueryCtx, file: Doc<"files">) =>
  createPathResolver(ctx)(file);

/* ─────────────────────────────── Mutations ─────────────────────────────── */

const hunkArgs = {
  branchId: v.id("branches"),
  path: v.string(),
  hunkId: v.number(),
};

const getReviewable = async (
  ctx: QueryCtx,
  args: { branchId: Id<"branches">; path: string },
) => {
  const branch = await requireOpen(ctx, args.branchId);
  await assertIdle(ctx, branch);
  const row = await getEntry(ctx, branch._id, normalizePath(args.path));
  if (!row) throw new ConvexError(ALREADY_REVIEWED);
  const hunks = hunksOf(row);
  if (!hunks) {
    throw new ConvexError(
      "This file can't be reviewed change by change. Undo or keep the whole file.",
    );
  }
  return { branch, row, hunks };
};

/** Runs a revert of one branch path and resolves to the id that undoes it. */
const undoableOnBranch = async (
  ctx: MutationCtx,
  branch: Doc<"branches">,
  row: Doc<"branchFiles">,
  revert: () => Promise<unknown>,
) => {
  await revert();
  const after = await getEntry(ctx, branch._id, row.path);
  const undoId = await saveRevert(ctx, branch.projectId, [
    {
      kind: "branchRow",
      branchId: branch._id,
      path: row.path,
      row: branchRowState(row),
      left: await fingerprint(after ? branchRowState(after) : null),
    },
  ]);
  return { undoId };
};

/** Keeps one hunk: the branch's text stays, the hunk stops asking for review. */
export const keepHunk = mutation({
  args: hunkArgs,
  handler: async (ctx, args) => {
    const { row, hunks } = await getReviewable(ctx, args);
    const hunk = hunks.find((h) => h.id === args.hunkId);
    if (!hunk || !isOpen(hunk)) throw new ConvexError(ALREADY_REVIEWED);
    await ctx.db.patch(row._id, {
      keptIds: [...(row.keptIds ?? []), hunk.id],
      updatedAt: Date.now(),
    });
  },
});

/** Undoes one hunk on the branch: its lines go back to main's. */
export const undoHunk = mutation({
  args: hunkArgs,
  handler: async (ctx, args) => {
    const { branch, row, hunks } = await getReviewable(ctx, args);
    const hunk = hunks.find((h) => h.id === args.hunkId);
    if (!hunk || !isOpen(hunk)) throw new ConvexError(ALREADY_REVIEWED);
    if (hunk.state === "edited") throw new ConvexError(EDITED_MESSAGE);
    const content = undoInText(row.content ?? "", hunk);
    if (content === null) throw new ConvexError(EDITED_MESSAGE);
    return await undoableOnBranch(ctx, branch, row, () =>
      writeBranchFile(ctx, branch, row.path, content, { agent: false }),
    );
  },
});

/** Drops the branch's change to one file: it reads main's version again. */
export const undoFile = mutation({
  args: { branchId: v.id("branches"), path: v.string() },
  handler: async (ctx, args) => {
    const branch = await requireOpen(ctx, args.branchId);
    await assertIdle(ctx, branch);
    const path = normalizePath(args.path);
    const row = await getEntry(ctx, branch._id, path);
    if (!row) return { undoId: null };
    return await undoableOnBranch(ctx, branch, row, () =>
      resolveConflict(ctx, branch, path, "main"),
    );
  },
});

/** Keeps every open hunk of one file. */
export const keepFile = mutation({
  args: { branchId: v.id("branches"), path: v.string() },
  handler: async (ctx, args) => {
    const branch = await requireOpen(ctx, args.branchId);
    const row = await getEntry(ctx, branch._id, normalizePath(args.path));
    const hunks = row ? hunksOf(row) : null;
    if (!row || !hunks) return;
    await ctx.db.patch(row._id, {
      keptIds: [
        ...(row.keptIds ?? []),
        ...hunks.filter(isOpen).map((hunk) => hunk.id),
      ],
      updatedAt: Date.now(),
    });
  },
});

/** Settles one conflict by taking the branch's or main's version. */
export const resolve = mutation({
  args: {
    branchId: v.id("branches"),
    path: v.string(),
    take: v.union(v.literal("branch"), v.literal("main")),
  },
  handler: async (ctx, args) => {
    const branch = await requireOpen(ctx, args.branchId);
    await assertIdle(ctx, branch);
    await resolveConflict(ctx, branch, normalizePath(args.path), args.take);
  },
});

/**
 * Settles one conflict with a text put together from both versions. Refused
 * when either side changed since, so nobody's newer text is dropped.
 */
export const resolveMerged = mutation({
  args: {
    branchId: v.id("branches"),
    path: v.string(),
    content: v.string(),
    /** The versions the text was made from. */
    main: v.string(),
    branch: v.string(),
  },
  handler: async (ctx, args) => {
    const branch = await requireOpen(ctx, args.branchId);
    await assertIdle(ctx, branch);
    const path = normalizePath(args.path);
    const row = await getEntry(ctx, branch._id, path);
    const conflict = row && (await conflictOf(ctx, row));
    if (
      !conflict ||
      conflict.main !== args.main ||
      row.kind !== "file" ||
      (row.content ?? "") !== args.branch
    ) {
      throw new ConvexError(
        "This file changed while you were merging it. Check it again, then save.",
      );
    }
    await resolveConflict(ctx, branch, path, "branch");
    await writeBranchFile(ctx, branch, path, args.content, { agent: false });
  },
});

/**
 * Applies the branch to main. Refused while its run is going or when a file
 * conflicts (the error's data lists the paths); nothing is half-applied.
 */
export const merge = mutation({
  args: { branchId: v.id("branches") },
  handler: async (ctx, args) => {
    const branch = await requireOpen(ctx, args.branchId);
    await assertIdle(ctx, branch);
    const changed = await mergeBranch(ctx, branch);
    // Its runs can't be undone on the branch anymore.
    await ctx.scheduler.runAfter(0, internal.branches.purgeEntries, {
      branchId: branch._id,
    });
    return { changed };
  },
});

/** Throws the branch's changes away. Its thread keeps its messages. */
export const discard = mutation({
  args: { branchId: v.id("branches") },
  handler: async (ctx, args) => {
    const branch = await requireOpen(ctx, args.branchId);
    await assertIdle(ctx, branch);
    const now = Date.now();
    await ctx.db.patch(branch._id, {
      status: "discarded",
      changes: 0,
      updatedAt: now,
    });
    await deleteEntriesBatch(ctx, branch._id);
    await ctx.scheduler.runAfter(0, internal.branches.purgeEntries, {
      branchId: branch._id,
    });
  },
});

/** Deletes a branch's layer rows in batches (and the branch, with `remove`). */
export const purgeEntries = internalMutation({
  args: { branchId: v.id("branches"), remove: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const branch = await ctx.db.get(args.branchId);
    // Reopened meanwhile: its old rows were cleared when it reopened, and
    // only undo records from before it started again are stale.
    const reopened = !args.remove && branch?.status === "open";
    const filesDone =
      reopened || (await deleteEntriesBatch(ctx, args.branchId));
    const undoDone = await deleteUndoBatch(
      ctx,
      args.branchId,
      reopened && branch ? branch.baseAt : undefined,
    );
    if (!filesDone || !undoDone) {
      await ctx.scheduler.runAfter(0, internal.branches.purgeEntries, args);
      return;
    }
    if (args.remove && (await ctx.db.get(args.branchId))) {
      await ctx.db.delete(args.branchId);
    }
  },
});

/** What an editor saves, with what others saved to the file since merged in. */
const mergedInto = (
  node: { content?: string },
  { base, content }: { base?: string; content: string },
) =>
  base === undefined ? content : mergeTexts(base, content, node.content ?? "");

/** An editor save while viewing a branch: the text goes to the branch. */
export const saveFile = mutation({
  args: {
    branchId: v.id("branches"),
    fileId: v.id("files"),
    content: v.string(),
    base: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const branch = await requireOpen(ctx, args.branchId);
    const file = await ctx.db.get(args.fileId);
    if (!file || file.projectId !== branch.projectId || file.type !== "file") {
      throw new ConvexError("File not found");
    }
    if (file.storageId) throw new ConvexError("Binary files can't be edited");
    const path = await pathOf(ctx, file);
    const node = await readNode(ctx, branch.projectId, branch._id, path);
    if (!node) throw new ConvexError("This file was deleted on the branch.");
    await writeBranchFile(ctx, branch, path, mergedInto(node, args), {
      agent: false,
    });
  },
});

/** Saves the editor's text for a branch file opened by path (see `fileAtPath`). */
export const savePath = mutation({
  args: {
    branchId: v.id("branches"),
    path: v.string(),
    content: v.string(),
    base: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const branch = await requireOpen(ctx, args.branchId);
    const path = normalizePath(args.path);
    const node = await readNode(ctx, branch.projectId, branch._id, path);
    if (!node) throw new ConvexError("This file was deleted on the branch.");
    if (node.type !== "file") throw new ConvexError(`"${path}" is a folder.`);
    await writeBranchFile(ctx, branch, path, mergedInto(node, args), {
      agent: false,
    });
  },
});

/** Resolves a project path on main, e.g. to open a branch file's main copy. */
export const mainFileId = query({
  args: { projectId: v.id("projects"), path: v.string() },
  handler: async (ctx, args) => {
    await verifyProjectAccess(ctx, args.projectId, "view");
    return await fileIdAtPath(ctx, args.projectId, args.path);
  },
});

/* ───────────────────────── Server (GitHub pull requests) ───────────────────────── */

/**
 * A branch with its changed files and its project's repository link, for
 * pushing it to GitHub. Trusted server code only (internal key).
 */
export const getForPush = query({
  args: { internalKey: v.string(), branchId: v.id("branches") },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const branch = await ctx.db.get(args.branchId);
    if (!branch) return null;
    const project = await getLiveProject(ctx, branch.projectId);
    if (!project) return null;
    const rows = await listEntries(ctx, branch._id);
    assertWholeLayer(rows);
    const conversation = branch.conversationId
      ? await ctx.db.get(branch.conversationId)
      : null;
    const conflicts: string[] = [];
    for (const row of rows) {
      if (await conflictOf(ctx, row)) conflicts.push(row.path);
    }
    return {
      branch: summary(branch),
      pushedSha: branch.pushedSha ?? null,
      /** Files main changed too: pushing them would undo main's side. */
      conflicts,
      title: conversation?.title ?? branch.name,
      issue: conversation?.issue ?? null,
      ownerId: project.ownerId,
      git: project.git ?? null,
      files: rows
        .filter((row) => changeKindOf(row) !== null)
        .map((row) => ({
          path: row.path,
          deleted: row.kind !== "file",
          content: row.kind === "file" ? (row.content ?? "") : undefined,
        })),
    };
  },
});

/** Records what was pushed for a branch, before its pull request exists. */
export const setPushedSha = mutation({
  args: {
    internalKey: v.string(),
    branchId: v.id("branches"),
    sha: v.string(),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const branch = await ctx.db.get(args.branchId);
    if (branch) await ctx.db.patch(branch._id, { pushedSha: args.sha });
  },
});

/** Records the pull request opened (or refreshed) for a branch. */
export const setPullRequest = mutation({
  args: {
    internalKey: v.string(),
    branchId: v.id("branches"),
    pr: branchPullRequest,
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const branch = await ctx.db.get(args.branchId);
    if (!branch) return;
    // Not `updatedAt`: that marks changes to the files, for "not pushed yet".
    await ctx.db.patch(branch._id, { pr: args.pr });
  },
});
