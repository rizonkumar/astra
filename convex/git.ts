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
  internalMutation,
  mutation,
  query,
  type MutationCtx,
} from "./_generated/server";
import { touchProject } from "./lib/files";
import {
  computeChanges,
  deleteBaselineBatch,
  getBaselineRow,
  gitBlobSha,
  isLocallyChanged,
} from "./lib/git";
import { validateInternalKey, verifyProjectAccess } from "./lib/guards";
import {
  ensureFolder,
  normalizePath,
  resolvePath,
  splitPath,
} from "./lib/paths";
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
  blobSha: string,
  fileUpdatedAt: number,
) => {
  const row = await getBaselineRow(ctx, projectId, path);
  if (row) {
    await ctx.db.patch(row._id, { blobSha, fileUpdatedAt });
  } else {
    await ctx.db.insert("gitBaseline", {
      projectId,
      path,
      blobSha,
      fileUpdatedAt,
    });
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

/** Writes text or a stored blob at `path`, creating folders; returns `updatedAt`. */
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
      await ctx.storage.delete(existing.storageId);
    }
    if (recordAsRestore && content !== undefined) {
      await recordVersion(ctx, existing, content, "restore");
    }
    await ctx.db.patch(existing._id, {
      content,
      storageId: data.storageId,
      updatedAt: now,
    });
    return now;
  }
  const { parentPath, name } = splitPath(path);
  await ctx.db.insert("files", {
    projectId,
    parentId: await ensureFolder(ctx, projectId, parentPath),
    name,
    type: "file",
    content,
    storageId: data.storageId,
    updatedAt: now,
  });
  return now;
};

const deleteFile = async (ctx: MutationCtx, file: Doc<"files"> | null) => {
  if (!file) return;
  if (file.storageId) await ctx.storage.delete(file.storageId);
  await ctx.db.delete(file._id);
};

// ── Panel (signed-in owner) ────────────────────────────────────────────────

/** The repository link and every local change, for the Source Control panel. */
export const status = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    const { project } = await verifyProjectAccess(ctx, args.projectId);
    if (!project.git) return { connected: false as const };
    const { owner, repo, branch, headSha, lastSyncedAt, sync } = project.git;
    return {
      connected: true as const,
      owner,
      repo,
      branch,
      headSha,
      lastSyncedAt,
      sync,
      changes: await computeChanges(ctx, project),
    };
  },
});

/** The current text of a changed path; the synced text comes from GitHub by `baseSha`. */
export const fileDiff = query({
  args: { projectId: v.id("projects"), path: v.string() },
  handler: async (ctx, args) => {
    const { project } = await verifyProjectAccess(ctx, args.projectId);
    const path = normalizePath(args.path);
    const [entry, base] = await Promise.all([
      resolvePath(ctx, args.projectId, path),
      getBaselineRow(ctx, args.projectId, path),
    ]);
    const file = asFile(entry);
    return {
      path,
      current: file && !file.storageId ? (file.content ?? "") : null,
      exists: Boolean(file),
      binary: Boolean(file?.storageId),
      baseSha: base?.blobSha ?? null,
      conflict: Boolean(project.git?.conflicts?.includes(path)),
    };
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

/** Unlinks the repository. Files are kept; the baseline is removed in batches. */
export const disconnect = mutation({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    const { project } = await verifyProjectAccess(ctx, args.projectId);
    if (project.git?.sync?.state === "running") {
      throw new ConvexError("Wait for the current sync to finish.");
    }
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

/** Owner, repository link, local changes and whether the project has any files. */
export const getSyncContext = query({
  args: { internalKey: v.string(), projectId: v.id("projects") },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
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
      changes: project.git ? await computeChanges(ctx, project) : [],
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
        })),
    );
    return { files, isDone, continueCursor };
  },
});

/** Path → blob SHA of everything synced. */
export const getBaseline = query({
  args: { internalKey: v.string(), projectId: v.id("projects") },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const rows = await ctx.db
      .query("gitBaseline")
      .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
      .collect();
    return rows.map(({ path, blobSha }) => ({ path, blobSha }));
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
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const project = await getProjectOrThrow(ctx, args.projectId);
    const { sync } = requireGit(project);
    const now = Date.now();
    if (sync?.state === "running" && now - sync.startedAt < STALE_SYNC_MS) {
      return false;
    }
    await patchGit(ctx, project, {
      sync: { operation: args.operation, state: "running", startedAt: now },
    });
    return true;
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
    await patchGit(ctx, project, {
      sync: { ...project.git.sync, state: "failed", error: args.error },
    });
  },
});

export const finishSync = mutation({
  args: {
    internalKey: v.string(),
    projectId: v.id("projects"),
    headSha: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const project = await getProjectOrThrow(ctx, args.projectId);
    await patchGit(ctx, project, {
      headSha: args.headSha,
      lastSyncedAt: Date.now(),
      sync: undefined,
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

/** Deletes one batch of baseline rows; true once none are left. */
export const clearBaseline = mutation({
  args: { internalKey: v.string(), projectId: v.id("projects") },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    return await deleteBaselineBatch(ctx, args.projectId);
  },
});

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

    for (const entry of args.entries) {
      const path = normalizePath(entry.path);
      const [found, base] = await Promise.all([
        resolvePath(ctx, args.projectId, path),
        getBaselineRow(ctx, args.projectId, path),
      ]);
      const local = asFile(found);
      const deleted = "deleted" in entry;

      if (!args.force && (await isLocallyChanged(local, base))) {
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
          if (entry.storageId) await ctx.storage.delete(entry.storageId);
          await setBaseline(
            ctx,
            args.projectId,
            path,
            entry.sha,
            sameOnBothSides && local ? local.updatedAt : 0,
          );
        }
        if (sameOnBothSides) conflicts.delete(path);
        else conflicts.add(path);
        continue;
      }

      if (deleted) {
        await deleteFile(ctx, local);
        await removeBaseline(ctx, args.projectId, path);
      } else {
        const updatedAt = await writeFile(
          ctx,
          args.projectId,
          path,
          entry,
          args.force,
        );
        await setBaseline(ctx, args.projectId, path, entry.sha, updatedAt);
      }
      conflicts.delete(path);
    }

    await patchGit(ctx, project, { conflicts: [...conflicts] });
    await touchProject(ctx, args.projectId);
  },
});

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
        }),
        v.object({ path: v.string(), deleted: v.literal(true) }),
      ),
    ),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const project = await getProjectOrThrow(ctx, args.projectId);
    const conflicts = new Set(requireGit(project).conflicts);
    for (const entry of args.entries) {
      if ("deleted" in entry) {
        await removeBaseline(ctx, args.projectId, entry.path);
      } else {
        await setBaseline(
          ctx,
          args.projectId,
          entry.path,
          entry.blobSha,
          entry.fileUpdatedAt,
        );
      }
      conflicts.delete(entry.path);
    }
    await patchGit(ctx, project, { conflicts: [...conflicts] });
  },
});
