/**
 * Source control: a project's link to a GitHub repository and its local
 * changes against the last synced state (`gitBaseline`). GitHub itself is
 * only called from the Next.js server (`src/features/source-control/server`),
 * which uses the internal-key functions below.
 */
import { paginationOptsValidator } from "convex/server";
import { ConvexError, v } from "convex/values";

import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  action,
  internalMutation,
  internalQuery,
  mutation,
  query,
  type ActionCtx,
  type MutationCtx,
} from "./_generated/server";
import { expireStale } from "./deployments";
import { takeStorage } from "./lib/accountLimits";
import { deleteTree, hasChildren, touchProject } from "./lib/files";
import {
  baselinePage,
  deleteBaselineBatch,
  deleteStagedRow,
  getBaselineRow,
  getStagedRow,
  gitBlobSha,
  hasStagedChange,
  heldByPath,
  heldRows,
  isLocallyChanged,
  isStagedStale,
  localChangesPage,
  MAX_STAGED_BYTES,
  MAX_STAGED_FILE_BYTES,
  MAX_STAGED_FILES,
  stagedRows,
  type GitChange,
} from "./lib/git";
import { validateInternalKey, verifyProjectAccess } from "./lib/guards";
import {
  createPathResolver,
  ensureFolder,
  normalizePath,
  resolvePath,
  splitPath,
} from "./lib/paths";
import { deleteStoredBlob } from "./lib/uploads";
import { recordVersion } from "./lib/versions";

/** A "running" sync older than this is treated as dead (its job crashed). */
const STALE_SYNC_MS = 15 * 60 * 1000;

type GitLink = NonNullable<Doc<"projects">["git"]>;

const getProjectOrThrow = async (
  ctx: MutationCtx,
  projectId: Id<"projects">,
) => {
  const project = await ctx.db.get(projectId);
  if (!project) throw new ConvexError("Project not found");
  return project;
};

const requireGit = (project: Doc<"projects">): GitLink => {
  if (!project.git) {
    throw new ConvexError("This project isn't connected to a repository.");
  }
  return project.git;
};

const patchGit = (
  ctx: MutationCtx,
  project: Doc<"projects">,
  changes: Partial<GitLink>,
) => ctx.db.patch(project._id, { git: { ...requireGit(project), ...changes } });

const setBaseline = async (
  ctx: MutationCtx,
  projectId: Id<"projects">,
  path: string,
  synced: {
    blobSha: string;
    fileUpdatedAt: number;
    fileId?: Id<"files">;
    mergeBaseSha?: string;
  },
) => {
  const row = await getBaselineRow(ctx, projectId, path);
  // Always written, so a settled conflict doesn't leave its merge base.
  const values = { ...synced, mergeBaseSha: synced.mergeBaseSha };
  if (row) {
    await ctx.db.patch(row._id, values);
  } else {
    await ctx.db.insert("gitBaseline", { projectId, path, ...values });
  }
};

const removeBaseline = async (
  ctx: MutationCtx,
  projectId: Id<"projects">,
  path: string,
) => {
  const row = await getBaselineRow(ctx, projectId, path);
  if (row) await ctx.db.delete(row._id);
};

const asFile = (entry: Doc<"files"> | null) =>
  entry?.type === "file" ? entry : null;

/** Writes text or a stored blob at `path`, creating folders; returns its id and `updatedAt`. */
const writeFile = async (
  ctx: MutationCtx,
  projectId: Id<"projects">,
  path: string,
  data: { content?: string; storageId?: Id<"_storage"> },
  recordAsRestore: boolean,
) => {
  const now = Date.now();
  const existing = await resolvePath(ctx, projectId, path);
  if (existing?.type === "folder") {
    throw new ConvexError(`"${path}" is a folder in this project.`);
  }
  const content = data.storageId ? undefined : (data.content ?? "");
  if (existing) {
    if (existing.storageId && existing.storageId !== data.storageId) {
      await deleteStoredBlob(ctx, existing.storageId);
    }
    if (recordAsRestore && content !== undefined) {
      await recordVersion(ctx, existing, content, "restore");
    }
    await ctx.db.patch(existing._id, {
      content,
      storageId: data.storageId,
      updatedAt: now,
    });
    return { fileId: existing._id, fileUpdatedAt: now };
  }
  const { parentPath, name } = splitPath(path);
  const fileId = await ctx.db.insert("files", {
    projectId,
    parentId: await ensureFolder(ctx, projectId, parentPath),
    name,
    type: "file",
    content,
    storageId: data.storageId,
    updatedAt: now,
  });
  return { fileId, fileUpdatedAt: now };
};

// ── Panel (signed-in owner) ────────────────────────────────────────────────

/**
 * The repository link for the Source Control panel. Reads only the project,
 * so it stays cheap on every save; `revision` changes whenever local changes
 * may have, telling the panel to refetch them with `changes`.
 */
export const status = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    const { project } = await verifyProjectAccess(ctx, args.projectId);
    if (!project.git) return { connected: false as const };
    const {
      owner,
      repo,
      branch,
      headSha,
      lastSyncedAt,
      sync,
      conflicts,
      note,
      lastResult,
    } = project.git;
    return {
      connected: true as const,
      owner,
      repo,
      branch,
      headSha,
      lastSyncedAt,
      sync,
      note,
      lastResult,
      /** Files a pull left to merge. */
      conflictCount: conflicts?.length ?? 0,
      revision: [
        project.updatedAt,
        lastSyncedAt ?? 0,
        headSha ?? "",
        ...(conflicts ?? []),
      ].join("\n"),
    };
  },
});

type ChangesPage = Awaited<ReturnType<typeof localChangesPage>>;
type BaselinePage = Awaited<ReturnType<typeof baselinePage>>;

export const changesPage = internalQuery({
  args: { projectId: v.id("projects"), cursor: v.union(v.string(), v.null()) },
  handler: (ctx, args) => localChangesPage(ctx, args.projectId, args.cursor),
});

export const baselineRowsPage = internalQuery({
  args: { projectId: v.id("projects"), cursor: v.union(v.string(), v.null()) },
  handler: (ctx, args) => baselinePage(ctx, args.projectId, args.cursor),
});

/** Pages through `next` until `isDone`, calling `onPage` with each page. */
const forEachPage = async <
  Page extends { isDone: boolean; continueCursor: string },
>(
  next: (cursor: string | null) => Promise<Page>,
  onPage: (page: Page) => void,
) => {
  let cursor: string | null = null;
  for (;;) {
    const page = await next(cursor);
    onPage(page);
    if (page.isDone) return;
    cursor = page.continueCursor;
  }
};

/**
 * Every local change of a connected project, sorted by path. Reads files and
 * baseline in bounded pages, so it works past one function's read limit.
 */
const collectChanges = async (
  ctx: ActionCtx,
  projectId: Id<"projects">,
  conflicts: string[] | undefined,
): Promise<GitChange[]> => {
  const conflicted = new Set(conflicts);
  const paths = new Set<string>();
  const changes: GitChange[] = [];

  await forEachPage(
    (cursor): Promise<ChangesPage> =>
      ctx.runQuery(internal.git.changesPage, { projectId, cursor }),
    (page) => {
      for (const path of page.paths) paths.add(path);
      for (const change of page.changes) {
        changes.push({ ...change, conflict: conflicted.has(change.path) });
      }
    },
  );
  await forEachPage(
    (cursor): Promise<BaselinePage> =>
      ctx.runQuery(internal.git.baselineRowsPage, { projectId, cursor }),
    (page) => {
      for (const row of page.rows) {
        if (paths.has(row.path)) continue;
        changes.push({
          path: row.path,
          kind: "deleted",
          binary: false,
          conflict: conflicted.has(row.path),
          baseSha: row.blobSha,
        });
      }
    },
  );
  return changes.sort((a, b) => a.path.localeCompare(b.path));
};

export const ownedGitLink = internalQuery({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    const { project } = await verifyProjectAccess(ctx, args.projectId);
    return project.git ?? null;
  },
});

/** Every local change, for the Source Control panel (refetched on `status.revision`). */
export const changes = action({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args): Promise<GitChange[]> => {
    const git: GitLink | null = await ctx.runQuery(internal.git.ownedGitLink, {
      projectId: args.projectId,
    });
    return git ? await collectChanges(ctx, args.projectId, git.conflicts) : [];
  },
});

/** The current text of a changed path; the synced text comes from GitHub by `baseSha`. */
export const fileDiff = query({
  args: { projectId: v.id("projects"), path: v.string() },
  handler: async (ctx, args) => {
    const { project } = await verifyProjectAccess(ctx, args.projectId);
    const path = normalizePath(args.path);
    const [entry, base, row] = await Promise.all([
      resolvePath(ctx, args.projectId, path),
      getBaselineRow(ctx, args.projectId, path),
      getStagedRow(ctx, args.projectId, path),
    ]);
    const file = asFile(entry);
    return {
      staged: row
        ? { content: row.content, stale: isStagedStale(row, base) }
        : null,
      path,
      current: file && !file.storageId ? (file.content ?? "") : null,
      exists: Boolean(file),
      binary: Boolean(file?.storageId),
      baseSha: base?.blobSha ?? null,
      mergeBaseSha: base?.mergeBaseSha ?? null,
      conflict: Boolean(project.git?.conflicts?.includes(path)),
    };
  },
});

/** The files staged in part, and which sides of each still differ. */
export const staged = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    await verifyProjectAccess(ctx, args.projectId);
    const rows = await stagedRows(ctx, args.projectId);
    return await Promise.all(
      rows.map(async (row) => {
        const [entry, base] = await Promise.all([
          resolvePath(ctx, args.projectId, row.path),
          getBaselineRow(ctx, args.projectId, row.path),
        ]);
        const file = asFile(entry);
        const stale = isStagedStale(row, base);
        const inIndex = Boolean(row.baseSha) || row.content !== "";
        return {
          path: row.path,
          baseSha: row.baseSha ?? null,
          stale,
          hasStaged: !stale && (await hasStagedChange(row)),
          hasUnstaged: file
            ? !inIndex ||
              Boolean(file.storageId) ||
              (file.content ?? "") !== row.content
            : inIndex,
        };
      }),
    );
  },
});

const byteLength = (text: string) => new TextEncoder().encode(text).byteLength;

const assertNotSyncing = (git: GitLink) => {
  if (
    git.sync?.state === "running" &&
    Date.now() - git.sync.startedAt < STALE_SYNC_MS
  ) {
    throw new ConvexError("Wait for the current sync to finish.");
  }
};

/**
 * Sets what a commit will push for one file, after a single change was staged
 * or unstaged. Refused when the staged text moved on since the diff was shown
 * (another tab), or the file was synced again (a pull).
 */
export const stageContent = mutation({
  args: {
    projectId: v.id("projects"),
    path: v.string(),
    content: v.string(),
    /** The synced blob the diff was made from; null for a new file. */
    baseSha: v.union(v.string(), v.null()),
    /** What was staged in part when the diff was made; null when nothing was. */
    previous: v.union(v.string(), v.null()),
  },
  handler: async (ctx, args) => {
    const { project } = await verifyProjectAccess(ctx, args.projectId);
    const git = requireGit(project);
    assertNotSyncing(git);
    const path = normalizePath(args.path);
    const [base, row, rows] = await Promise.all([
      getBaselineRow(ctx, args.projectId, path),
      getStagedRow(ctx, args.projectId, path),
      stagedRows(ctx, args.projectId),
    ]);
    if (git.conflicts?.includes(path)) {
      throw new ConvexError("Settle the conflict in this file first.");
    }
    const previous = row && !isStagedStale(row, base) ? row.content : null;
    if (
      previous !== args.previous ||
      (base?.blobSha ?? null) !== args.baseSha
    ) {
      throw new ConvexError(
        "What was staged changed in the meantime. Check the diff and try again.",
      );
    }
    const size = byteLength(args.content);
    const total = rows.reduce(
      (sum, other) =>
        other._id === row?._id ? sum : sum + byteLength(other.content),
      size,
    );
    if (
      size > MAX_STAGED_FILE_BYTES ||
      total > MAX_STAGED_BYTES ||
      (!row && rows.length >= MAX_STAGED_FILES)
    ) {
      throw new ConvexError(
        "Too much is staged in parts. Commit it first, or stage whole files.",
      );
    }
    const values = { content: args.content, baseSha: base?.blobSha };
    if (row) await ctx.db.patch(row._id, values);
    else {
      await ctx.db.insert("gitStaged", {
        projectId: args.projectId,
        path,
        ...values,
      });
    }
  },
});

/** Forgets what was staged in part; the files themselves aren't touched. */
export const clearStaged = mutation({
  args: { projectId: v.id("projects"), paths: v.array(v.string()) },
  handler: async (ctx, args) => {
    await verifyProjectAccess(ctx, args.projectId);
    for (const path of args.paths) {
      await deleteStagedRow(ctx, args.projectId, normalizePath(path));
    }
  },
});

/** The changed paths the user left out of the next commit. */
export const held = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    await verifyProjectAccess(ctx, args.projectId);
    return (await heldRows(ctx, args.projectId)).map((row) => row.path);
  },
});

/**
 * Stages or unstages whole files, dropping what was staged of them in part.
 * An unstaged path stays out of commits until it is staged again.
 */
export const setStaged = mutation({
  args: {
    projectId: v.id("projects"),
    paths: v.array(v.string()),
    staged: v.boolean(),
  },
  handler: async (ctx, args) => {
    await verifyProjectAccess(ctx, args.projectId);
    const paths = new Set(args.paths.map(normalizePath));
    const held = await heldByPath(ctx, args.projectId);
    for (const row of await stagedRows(ctx, args.projectId)) {
      if (paths.has(row.path)) await ctx.db.delete(row._id);
    }
    for (const path of paths) {
      const row = held.get(path);
      if (args.staged && row) await ctx.db.delete(row._id);
      if (!args.staged && !row) {
        await ctx.db.insert("gitHeld", { projectId: args.projectId, path });
      }
    }
  },
});

/** Puts a file staged in part back to its staged text, keeping what's staged. */
export const discardUnstaged = mutation({
  args: {
    projectId: v.id("projects"),
    path: v.string(),
  },
  handler: async (ctx, args) => {
    const { project } = await verifyProjectAccess(ctx, args.projectId);
    assertNotSyncing(requireGit(project));
    const path = normalizePath(args.path);
    const [entry, base, row] = await Promise.all([
      resolvePath(ctx, args.projectId, path),
      getBaselineRow(ctx, args.projectId, path),
      getStagedRow(ctx, args.projectId, path),
    ]);
    if (
      !row ||
      isStagedStale(row, base) ||
      (!row.baseSha && row.content === "")
    ) {
      throw new ConvexError("Nothing is staged for this file any more.");
    }
    const file = asFile(entry);
    await writeFile(ctx, args.projectId, path, { content: row.content }, true);
    await takeStorage(
      ctx,
      args.projectId,
      row.content.length - (file?.content?.length ?? 0),
    );
    // With nothing staged, the file is back to the last sync: forget the part.
    if (!(await hasStagedChange(row))) await ctx.db.delete(row._id);
    await touchProject(ctx, args.projectId);
  },
});

/**
 * What is staged in part, for a commit. Every such file is listed, also one
 * with nothing staged, so none of them is committed whole.
 */
export const readStaged = query({
  args: {
    internalKey: v.string(),
    projectId: v.id("projects"),
    paths: v.optional(v.array(v.string())),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const wanted = args.paths && new Set(args.paths);
    const rows = (await stagedRows(ctx, args.projectId)).filter(
      (row) => !wanted || wanted.has(row.path),
    );
    const read = await Promise.all(
      rows.map(async (row) => {
        const [entry, base] = await Promise.all([
          resolvePath(ctx, args.projectId, row.path),
          getBaselineRow(ctx, args.projectId, row.path),
        ]);
        const stale = isStagedStale(row, base);
        return {
          path: row.path,
          content: row.content,
          baseSha: row.baseSha ?? null,
          fileId: asFile(entry)?._id,
          stale,
          changed: !stale && (await hasStagedChange(row)),
        };
      }),
    );
    return read;
  },
});

/** Resolves a conflict in favour of the local version (it stays a change to commit). */
export const keepMine = mutation({
  args: { projectId: v.id("projects"), path: v.string() },
  handler: async (ctx, args) => {
    const { project } = await verifyProjectAccess(ctx, args.projectId);
    const git = requireGit(project);
    await patchGit(ctx, project, {
      conflicts: git.conflicts?.filter((path) => path !== args.path),
    });
  },
});

/**
 * Resolves a conflict with a text put together from both versions; it stays a
 * change to commit. Refused when the file changed since.
 */
export const resolveMerged = mutation({
  args: {
    projectId: v.id("projects"),
    path: v.string(),
    content: v.string(),
    /** The local and synced versions the text was made from. */
    current: v.string(),
    baseSha: v.string(),
  },
  handler: async (ctx, args) => {
    const { project } = await verifyProjectAccess(ctx, args.projectId);
    const git = requireGit(project);
    const path = normalizePath(args.path);
    const [entry, base] = await Promise.all([
      resolvePath(ctx, args.projectId, path),
      getBaselineRow(ctx, args.projectId, path),
    ]);
    const file = asFile(entry);
    if (
      !git.conflicts?.includes(path) ||
      !file ||
      file.storageId ||
      (file.content ?? "") !== args.current ||
      base?.blobSha !== args.baseSha
    ) {
      throw new ConvexError(
        "This file changed while you were merging it. Check it again, then save.",
      );
    }
    if (args.content !== args.current) {
      const now = Date.now();
      await recordVersion(ctx, file, args.content, "user");
      await ctx.db.patch(file._id, { content: args.content, updatedAt: now });
      await touchProject(ctx, args.projectId, now);
    }
    await patchGit(ctx, project, {
      conflicts: git.conflicts.filter((other) => other !== path),
    });
  },
});

/** Unlinks the repository. Files are kept; the baseline is removed in batches. */
export const disconnect = mutation({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    const { project } = await verifyProjectAccess(ctx, args.projectId);
    if (project.git) assertNotSyncing(project.git);
    await ctx.db.patch(args.projectId, { git: undefined });
    if (!(await deleteBaselineBatch(ctx, args.projectId))) {
      await ctx.scheduler.runAfter(0, internal.git.clearBaselineLater, {
        projectId: args.projectId,
      });
    }
  },
});

export const clearBaselineLater = internalMutation({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    if (!(await deleteBaselineBatch(ctx, args.projectId))) {
      await ctx.scheduler.runAfter(0, internal.git.clearBaselineLater, args);
    }
  },
});

// ── Sync engine (trusted server, internal key) ─────────────────────────────

export const syncProject = internalQuery({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    const project = await ctx.db.get(args.projectId);
    if (!project) return null;
    const anyFile = await ctx.db
      .query("files")
      .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
      .first();
    return {
      ownerId: project.ownerId,
      name: project.name,
      git: project.git ?? null,
      hasFiles: Boolean(anyFile),
    };
  },
});

type SyncProject = {
  ownerId: string;
  name: string;
  git: GitLink | null;
  hasFiles: boolean;
};

/** Owner, repository link, local changes and whether the project has any files. */
export const getSyncContext = action({
  args: { internalKey: v.string(), projectId: v.id("projects") },
  handler: async (
    ctx,
    args,
  ): Promise<(SyncProject & { changes: GitChange[] }) | null> => {
    validateInternalKey(args.internalKey);
    const project: SyncProject | null = await ctx.runQuery(
      internal.git.syncProject,
      { projectId: args.projectId },
    );
    if (!project) return null;
    return {
      ...project,
      changes: project.git
        ? await collectChanges(ctx, args.projectId, project.git.conflicts)
        : [],
    };
  },
});

/** Text or a storage URL for each existing path (missing paths are omitted). */
export const readFiles = query({
  args: {
    internalKey: v.string(),
    projectId: v.id("projects"),
    paths: v.array(v.string()),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const files = await Promise.all(
      args.paths.map(async (path) => {
        const file = asFile(await resolvePath(ctx, args.projectId, path));
        if (!file) return null;
        return {
          path,
          content: file.storageId ? undefined : (file.content ?? ""),
          storageUrl: file.storageId
            ? await ctx.storage.getUrl(file.storageId)
            : null,
          updatedAt: file.updatedAt,
          fileId: file._id,
        };
      }),
    );
    return files.filter((file) => file !== null);
  },
});

/**
 * One page of a project's files with full paths, text or a storage URL. Page
 * through with `continueCursor` until `isDone`; bound pages by bytes read.
 */
export const listFilesPage = query({
  args: {
    internalKey: v.string(),
    projectId: v.id("projects"),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const { page, isDone, continueCursor } = await ctx.db
      .query("files")
      .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
      .paginate(args.paginationOpts);
    const pathOf = createPathResolver(ctx);
    const files = await Promise.all(
      page
        .filter((file) => file.type === "file")
        .map(async (file) => ({
          path: await pathOf(file),
          content: file.storageId ? undefined : (file.content ?? ""),
          storageUrl: file.storageId
            ? await ctx.storage.getUrl(file.storageId)
            : null,
          updatedAt: file.updatedAt,
          fileId: file._id,
        })),
    );
    return { files, isDone, continueCursor };
  },
});

/**
 * One bounded page of the synced baseline (path → blob SHA). Call again with
 * `continueCursor` until `isDone`, so large repositories stay under one
 * function's read limit.
 */
export const getBaselinePage = query({
  args: {
    internalKey: v.string(),
    projectId: v.id("projects"),
    cursor: v.union(v.string(), v.null()),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    return await baselinePage(ctx, args.projectId, args.cursor);
  },
});

export const connect = mutation({
  args: {
    internalKey: v.string(),
    projectId: v.id("projects"),
    owner: v.string(),
    repo: v.string(),
    branch: v.string(),
    headSha: v.optional(v.string()),
  },
  handler: async (ctx, { internalKey, projectId, ...link }) => {
    validateInternalKey(internalKey);
    const project = await getProjectOrThrow(ctx, projectId);
    if (project.git) {
      throw new ConvexError("This project is already connected.");
    }
    const leftover = await ctx.db
      .query("gitBaseline")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .first();
    if (leftover) {
      throw new ConvexError(
        "The previous repository is still disconnecting. Try again in a moment.",
      );
    }
    await ctx.db.patch(projectId, { git: link });
  },
});

/** Points the project at another branch; `headSha` is set once a pull finishes. */
export const setBranch = mutation({
  args: {
    internalKey: v.string(),
    projectId: v.id("projects"),
    branch: v.string(),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const project = await getProjectOrThrow(ctx, args.projectId);
    await patchGit(ctx, project, { branch: args.branch });
  },
});

/** Marks a push/pull as running; false if one already is. */
export const startSync = mutation({
  args: {
    internalKey: v.string(),
    projectId: v.id("projects"),
    operation: v.union(v.literal("push"), v.literal("pull")),
    /** What a push commits. */
    paths: v.optional(v.array(v.string())),
    /** The asking tab's own name for it, to find its result by. */
    id: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const project = await getProjectOrThrow(ctx, args.projectId);
    const { sync, conflicts } = requireGit(project);
    // Pushing one would undo what is on GitHub without anyone choosing that.
    const unsettled = args.paths?.find((path) => conflicts?.includes(path));
    if (unsettled) {
      throw new ConvexError(`Settle the conflict in ${unsettled} first.`);
    }
    const now = Date.now();
    if (sync?.state === "running" && now - sync.startedAt < STALE_SYNC_MS) {
      return false;
    }
    await patchGit(ctx, project, {
      sync: {
        operation: args.operation,
        state: "running",
        startedAt: now,
        id: args.id,
      },
    });
    await ctx.scheduler.runAfter(STALE_SYNC_MS, internal.git.expireSync, {
      projectId: args.projectId,
      startedAt: now,
    });
    return true;
  },
});

/** Ends a sync whose job died without a word: the panel waits for it. */
export const expireSync = internalMutation({
  args: { projectId: v.id("projects"), startedAt: v.number() },
  handler: async (ctx, args) => {
    const project = await ctx.db.get(args.projectId);
    const sync = project?.git?.sync;
    if (sync?.state !== "running" || sync.startedAt !== args.startedAt) return;
    const error = `The ${sync.operation} was interrupted. Try again.`;
    await patchGit(ctx, project!, {
      sync: { ...sync, state: "failed", error },
      ...(sync.id && { lastResult: { id: sync.id, error } }),
    });
    if (project!.importStatus === "importing") {
      await ctx.db.patch(args.projectId, {
        importStatus: "failed",
        importError: error,
      });
    }
  },
});

/** An import that saved nothing for this long is dead: its tab was closed. */
const STALE_IMPORT_MS = 60 * 60 * 1000;
const PROJECTS_PER_SWEEP = 50;

/**
 * Cron: ends what would show as running for ever. Syncs and deploys end by
 * themselves (`expireSync`), except those from before that was there; nothing
 * else ends an import from a folder whose tab was closed.
 */
export const endInterrupted = internalMutation({
  args: { cursor: v.optional(v.string()) },
  handler: async (ctx, args): Promise<void> => {
    const { page, isDone, continueCursor } = await ctx.db
      .query("projects")
      .paginate({ cursor: args.cursor ?? null, numItems: PROJECTS_PER_SWEEP });
    const now = Date.now();
    for (const project of page) {
      const sync = project.git?.sync;
      if (sync?.state === "running") {
        if (now - sync.startedAt >= STALE_SYNC_MS) {
          await ctx.scheduler.runAfter(0, internal.git.expireSync, {
            projectId: project._id,
            startedAt: sync.startedAt,
          });
        }
      } else if (
        project.importStatus === "importing" &&
        now - project.updatedAt >= STALE_IMPORT_MS
      ) {
        await ctx.db.patch(project._id, {
          importStatus: "completed",
          importError: "The import was interrupted, so some files are missing.",
        });
      }
      await expireStale(ctx, project._id);
    }
    if (!isDone) {
      await ctx.scheduler.runAfter(0, internal.git.endInterrupted, {
        cursor: continueCursor,
      });
    }
  },
});

export const failSync = mutation({
  args: {
    internalKey: v.string(),
    projectId: v.id("projects"),
    error: v.string(),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const project = await ctx.db.get(args.projectId);
    if (!project?.git?.sync) return;
    const { sync } = project.git;
    await patchGit(ctx, project, {
      sync: { ...sync, state: "failed", error: args.error },
      ...(sync.id && { lastResult: { id: sync.id, error: args.error } }),
    });
  },
});

/** Each one's text may be read. */
const MAX_RECHECKED = 10;

/**
 * Files still to merge. One edited by hand into GitHub's version is no change
 * any more, so nothing lists it, and it needs no merging either.
 */
const openConflicts = async (
  ctx: MutationCtx,
  projectId: Id<"projects">,
  conflicts: string[],
) => {
  const isOpen = await Promise.all(
    conflicts.slice(0, MAX_RECHECKED).map(async (path) => {
      const [found, base] = await Promise.all([
        resolvePath(ctx, projectId, path),
        getBaselineRow(ctx, projectId, path),
      ]);
      return await isLocallyChanged(asFile(found), base);
    }),
  );
  return conflicts.filter((_, index) => isOpen[index] ?? true);
};

export const finishSync = mutation({
  args: {
    internalKey: v.string(),
    projectId: v.id("projects"),
    headSha: v.optional(v.string()),
    /** What a pull left out, or null; a push leaves the last pull's note. */
    note: v.optional(v.union(v.string(), v.null())),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const project = await getProjectOrThrow(ctx, args.projectId);
    const id = project.git?.sync?.id;
    const conflicts = project.git?.conflicts ?? [];
    await patchGit(ctx, project, {
      ...(conflicts.length > 0 && {
        conflicts: await openConflicts(ctx, args.projectId, conflicts),
      }),
      headSha: args.headSha,
      lastSyncedAt: Date.now(),
      sync: undefined,
      // Without an id the last result stays: this may be a second try of a
      // call that went through.
      ...(id && { lastResult: { id, headSha: args.headSha } }),
      ...(args.note !== undefined && { note: args.note ?? undefined }),
    });
  },
});

/** Clears a failed sync's message (the panel's dismiss). */
export const dismissSyncError = mutation({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    const { project } = await verifyProjectAccess(ctx, args.projectId);
    if (project.git?.sync?.state !== "failed") return;
    await patchGit(ctx, project, { sync: undefined });
  },
});

/** Clears the note about what the last pull left out. */
export const dismissNote = mutation({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    const { project } = await verifyProjectAccess(ctx, args.projectId);
    if (!project.git?.note) return;
    await patchGit(ctx, project, { note: undefined });
  },
});

/** Deletes one batch of baseline rows; true once none are left. */
export const clearBaseline = mutation({
  args: { internalKey: v.string(), projectId: v.id("projects") },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    return await deleteBaselineBatch(ctx, args.projectId);
  },
});

/** Removes a folder that has nothing left in it, and its parents likewise. */
const removeEmptyFolders = async (
  ctx: MutationCtx,
  folderId: Id<"files"> | undefined,
) => {
  const folder = folderId && (await ctx.db.get(folderId));
  if (!folder || (await hasChildren(ctx, folder))) return;
  await ctx.db.delete(folder._id);
  await removeEmptyFolders(ctx, folder.parentId);
};

const remoteEntry = v.union(
  v.object({
    path: v.string(),
    sha: v.string(),
    content: v.optional(v.string()),
    storageId: v.optional(v.id("_storage")),
  }),
  v.object({ path: v.string(), deleted: v.literal(true) }),
);

/**
 * Applies repository versions of paths. Pulls (`force: false`) only overwrite
 * paths without local changes; a path changed on both sides keeps the local
 * version, gets the remote version as its baseline and is marked a conflict.
 * Discards (`force: true`) always restore the given version.
 */
export const applyRemote = mutation({
  args: {
    internalKey: v.string(),
    projectId: v.id("projects"),
    entries: v.array(remoteEntry),
    force: v.boolean(),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const project = await getProjectOrThrow(ctx, args.projectId);
    const conflicts = new Set(requireGit(project).conflicts);
    const held = await heldByPath(ctx, args.projectId);

    let grown = 0;
    for (const entry of args.entries) {
      const path = normalizePath(entry.path);
      const [found, base] = await Promise.all([
        resolvePath(ctx, args.projectId, path),
        getBaselineRow(ctx, args.projectId, path),
      ]);
      const local = asFile(found);
      const deleted = "deleted" in entry;
      // A discard takes the staged part with it. A pull leaves it, marked out
      // of date by its `baseSha`, so the panel can say so.
      if (args.force) await deleteStagedRow(ctx, args.projectId, path);
      const changedHere = !args.force && (await isLocallyChanged(local, base));
      // Nothing here is being left out of a commit any more.
      const hold = held.get(path);
      if (hold && !changedHere) await ctx.db.delete(hold._id);

      if (changedHere) {
        const sameOnBothSides = deleted
          ? !local
          : Boolean(
              local &&
              !local.storageId &&
              entry.content !== undefined &&
              (await gitBlobSha(local.content ?? "")) === entry.sha,
            );
        if (deleted) {
          await removeBaseline(ctx, args.projectId, path);
        } else {
          if (entry.storageId) await deleteStoredBlob(ctx, entry.storageId);
          await setBaseline(ctx, args.projectId, path, {
            blobSha: entry.sha,
            fileUpdatedAt: sameOnBothSides && local ? local.updatedAt : 0,
            fileId: local?._id,
            // A second pull before the conflict is settled keeps the first
            // one's: that is still what the local changes were made to.
            mergeBaseSha: sameOnBothSides
              ? undefined
              : conflicts.has(path)
                ? base?.mergeBaseSha
                : base?.blobSha,
          });
        }
        if (sameOnBothSides) conflicts.delete(path);
        else conflicts.add(path);
        continue;
      }

      if (deleted) {
        if (local) {
          await deleteTree(ctx, local);
          // Git has no empty folders, and one could be in a file's way.
          await removeEmptyFolders(ctx, local.parentId);
        }
        await removeBaseline(ctx, args.projectId, path);
      } else {
        const stored =
          entry.storageId && (await ctx.db.system.get(entry.storageId));
        grown +=
          (stored ? stored.size : (entry.content?.length ?? 0)) -
          (local?.content?.length ?? 0);
        const written = await writeFile(
          ctx,
          args.projectId,
          path,
          entry,
          args.force,
        );
        await setBaseline(ctx, args.projectId, path, {
          blobSha: entry.sha,
          ...written,
        });
      }
      conflicts.delete(path);
    }

    await takeStorage(ctx, args.projectId, grown);
    await patchGit(ctx, project, { conflicts: [...conflicts] });
    await touchProject(ctx, args.projectId);
  },
});

const isSameText = async (
  ctx: MutationCtx,
  projectId: Id<"projects">,
  path: string,
  blobSha: string,
) => {
  const file = asFile(await resolvePath(ctx, projectId, path));
  return Boolean(
    file &&
    !file.storageId &&
    (await gitBlobSha(file.content ?? "")) === blobSha,
  );
};

/** Records pushed paths as synced (`fileUpdatedAt` = the version that was read). */
export const recordPush = mutation({
  args: {
    internalKey: v.string(),
    projectId: v.id("projects"),
    entries: v.array(
      v.union(
        v.object({
          path: v.string(),
          blobSha: v.string(),
          fileUpdatedAt: v.number(),
          fileId: v.optional(v.id("files")),
        }),
        v.object({ path: v.string(), deleted: v.literal(true) }),
      ),
    ),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const project = await getProjectOrThrow(ctx, args.projectId);
    const conflicts = new Set(requireGit(project).conflicts);
    const held = await heldByPath(ctx, args.projectId);
    const parts = new Map(
      (await stagedRows(ctx, args.projectId)).map((row) => [row.path, row]),
    );
    for (const entry of args.entries) {
      if ("deleted" in entry) {
        await removeBaseline(ctx, args.projectId, entry.path);
      } else {
        const { path, ...synced } = entry;
        await setBaseline(ctx, args.projectId, path, synced);
      }
      conflicts.delete(entry.path);

      const part = parts.get(entry.path);
      const hold = held.get(entry.path);
      if (!part && !hold) continue;
      // What was staged is in the commit now. Whatever the file has beyond
      // it was left out, and must not be staged by default from here on.
      const leftOut =
        !("deleted" in entry) &&
        !(await isSameText(ctx, args.projectId, entry.path, entry.blobSha));
      if (part) await ctx.db.delete(part._id);
      if (leftOut && !hold) {
        await ctx.db.insert("gitHeld", {
          projectId: args.projectId,
          path: entry.path,
        });
      }
      if (!leftOut && hold) await ctx.db.delete(hold._id);
    }
    await patchGit(ctx, project, { conflicts: [...conflicts] });
  },
});
