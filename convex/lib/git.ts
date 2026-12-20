/**
 * Git change detection against `gitBaseline` (the repository state at the
 * last pull/push). File write paths stay unaware of git: a file is "maybe
 * changed" when its `updatedAt` is newer than the baseline's, and changed
 * when its git blob SHA-1 no longer matches.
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

/** Every file (not folder) in a project, keyed by slash-separated path. */
export const loadWorkingTree = async (
  ctx: Ctx,
  projectId: Id<"projects">,
) => {
  const entries = await ctx.db
    .query("files")
    .withIndex("by_project", (q) => q.eq("projectId", projectId))
    .collect();
  const byId = new Map(entries.map((entry) => [entry._id, entry]));
  const paths = new Map<Id<"files">, string>();
  const pathOf = (entry: Doc<"files">): string => {
    const known = paths.get(entry._id);
    if (known !== undefined) return known;
    const parent = entry.parentId ? byId.get(entry.parentId) : undefined;
    const path = parent ? `${pathOf(parent)}/${entry.name}` : entry.name;
    paths.set(entry._id, path);
    return path;
  };

  const files = new Map<string, Doc<"files">>();
  for (const entry of entries) {
    if (entry.type === "file") files.set(pathOf(entry), entry);
  }
  return files;
};

export const loadBaseline = async (ctx: Ctx, projectId: Id<"projects">) => {
  const rows = await ctx.db
    .query("gitBaseline")
    .withIndex("by_project", (q) => q.eq("projectId", projectId))
    .collect();
  return new Map(rows.map((row) => [row.path, row]));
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

/** Whether a path differs from its synced version (either side may be missing). */
export const isLocallyChanged = async (
  file: Doc<"files"> | null | undefined,
  base: Doc<"gitBaseline"> | null | undefined,
) => {
  if (!file || !base) return Boolean(file) !== Boolean(base);
  if (file.updatedAt <= base.fileUpdatedAt) return false;
  // Stored files have no inline content to hash; a newer write counts as a change.
  if (file.storageId) return true;
  return (await gitBlobSha(file.content ?? "")) !== base.blobSha;
};

/** Local changes of a connected project, sorted by path. */
export const computeChanges = async (
  ctx: Ctx,
  project: Doc<"projects">,
): Promise<GitChange[]> => {
  const [files, baseline] = await Promise.all([
    loadWorkingTree(ctx, project._id),
    loadBaseline(ctx, project._id),
  ]);
  const conflicts = new Set(project.git?.conflicts);
  const changes: GitChange[] = [];

  for (const [path, file] of files) {
    const base = baseline.get(path);
    if (!(await isLocallyChanged(file, base))) continue;
    changes.push({
      path,
      kind: base ? "modified" : "added",
      binary: Boolean(file.storageId),
      conflict: conflicts.has(path),
      baseSha: base?.blobSha,
    });
  }
  for (const [path, base] of baseline) {
    if (files.has(path)) continue;
    changes.push({
      path,
      kind: "deleted",
      binary: false,
      conflict: conflicts.has(path),
      baseSha: base.blobSha,
    });
  }
  return changes.sort((a, b) => a.path.localeCompare(b.path));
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
