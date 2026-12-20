/**
 * Git change detection against `gitBaseline` (the repository state at the
 * last pull/push). File write paths stay unaware of git: a file is "maybe
 * changed" when its `updatedAt` is newer than the baseline's (or another file
 * now sits at the path), and changed when its git blob SHA-1 no longer
 * matches. Projects can exceed one function's read limit, so changes are
 * computed page by page (`localChangesPage`, `baselinePage`) by an action.
 */
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

type Ctx = QueryCtx | MutationCtx;

export type GitChangeKind = "added" | "modified" | "deleted";

export interface GitChange {
  path: string;
  kind: GitChangeKind;
  /** Stored in file storage (binary or very large text): no inline diff. */
  binary: boolean;
  /** A pull changed this path remotely while it had local changes. */
  conflict: boolean;
  /** Blob SHA of the synced version; absent for added files. */
  baseSha?: string;
}

const encoder = new TextEncoder();

/** Git's blob id: SHA-1 of `"blob <byteLength>\0" + content`. */
export const gitBlobSha = async (content: string) => {
  const body = encoder.encode(content);
  const header = encoder.encode(`blob ${body.byteLength}\0`);
  const bytes = new Uint8Array(header.byteLength + body.byteLength);
  bytes.set(header);
  bytes.set(body, header.byteLength);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-1", bytes));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
};

/** Per-page read budget: well under Convex's per-function read limit. */
const PAGE_BYTES = 4 * 1024 * 1024;
const FILES_PER_PAGE = 500;
const BASELINE_PER_PAGE = 2000;

/**
 * Full slash-separated paths for files of one query, caching folder lookups
 * so each ancestor is read once.
 */
export const createPathResolver = (ctx: Ctx) => {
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

export const getBaselineRow = (
  ctx: Ctx,
  projectId: Id<"projects">,
  path: string,
) =>
  ctx.db
    .query("gitBaseline")
    .withIndex("by_project_path", (q) =>
      q.eq("projectId", projectId).eq("path", path),
    )
    .unique();

/**
 * Whether a path differs from its synced version (either side may be missing).
 * A newer `updatedAt` on the synced file id means "maybe changed"; another
 * file at the path (e.g. after a folder rename or move) or a baseline row
 * without a file id is always compared by content.
 */
export const isLocallyChanged = async (
  file: Doc<"files"> | null | undefined,
  base: Doc<"gitBaseline"> | null | undefined,
) => {
  if (!file || !base) return Boolean(file) !== Boolean(base);
  if (base.fileId === file._id && file.updatedAt <= base.fileUpdatedAt) {
    return false;
  }
  // Stored files have no inline content to hash: a different file or a newer
  // write counts as a change.
  if (file.storageId) {
    return base.fileId !== undefined || file.updatedAt > base.fileUpdatedAt;
  }
  return (await gitBlobSha(file.content ?? "")) !== base.blobSha;
};

export type LocalChange = Omit<GitChange, "conflict">;

/**
 * Added and modified files among one page of a project's files, plus every
 * file path on the page (so a caller can find deleted paths afterwards).
 */
export const localChangesPage = async (
  ctx: QueryCtx,
  projectId: Id<"projects">,
  cursor: string | null,
) => {
  const { page, isDone, continueCursor } = await ctx.db
    .query("files")
    .withIndex("by_project", (q) => q.eq("projectId", projectId))
    .paginate({
      cursor,
      numItems: FILES_PER_PAGE,
      maximumBytesRead: PAGE_BYTES,
    });
  const pathOf = createPathResolver(ctx);
  const files = await Promise.all(
    page
      .filter((file) => file.type === "file")
      .map(async (file) => {
        const path = await pathOf(file);
        const base = await getBaselineRow(ctx, projectId, path);
        const change: LocalChange | null = (await isLocallyChanged(file, base))
          ? {
              path,
              kind: base ? "modified" : "added",
              binary: Boolean(file.storageId),
              baseSha: base?.blobSha,
            }
          : null;
        return { path, change };
      }),
  );
  return {
    paths: files.map((file) => file.path),
    changes: files.flatMap((file) => (file.change ? [file.change] : [])),
    isDone,
    continueCursor,
  };
};

/** One page of a project's baseline as path → blob SHA pairs. */
export const baselinePage = async (
  ctx: QueryCtx,
  projectId: Id<"projects">,
  cursor: string | null,
) => {
  const { page, isDone, continueCursor } = await ctx.db
    .query("gitBaseline")
    .withIndex("by_project", (q) => q.eq("projectId", projectId))
    .paginate({
      cursor,
      numItems: BASELINE_PER_PAGE,
      maximumBytesRead: PAGE_BYTES,
    });
  return {
    rows: page.map(({ path, blobSha }) => ({ path, blobSha })),
    isDone,
    continueCursor,
  };
};

const BASELINE_BATCH = 1000;

/** Deletes one batch of a project's baseline rows; true once none are left. */
export const deleteBaselineBatch = async (
  ctx: MutationCtx,
  projectId: Id<"projects">,
) => {
  const rows = await ctx.db
    .query("gitBaseline")
    .withIndex("by_project", (q) => q.eq("projectId", projectId))
    .take(BASELINE_BATCH);
  await Promise.all(rows.map((row) => ctx.db.delete(row._id)));
  return rows.length < BASELINE_BATCH;
};
