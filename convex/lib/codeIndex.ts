/**
 * What the index for search by meaning needs in more than one place. An index
 * has one `codeIndexes` row, a `codeFiles` row for each file it has seen and
 * a `codeVectors` row for each piece of code. It keeps no code.
 */
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { fromEnv } from "./accountLimits";

export type CodeIndex = Doc<"codeIndexes">;

/** The most pieces of code one project's index may have. */
export const maxIndexPieces = () =>
  fromEnv(process.env.FLINT_MAX_INDEX_PIECES, 10_000);

/** Edits often come in a row; the index waits until they stop for a moment. */
export const QUIET_MS = 20_000;
/** But not for ever, when someone keeps typing. */
const MAX_BEHIND_MS = 10 * 60_000;
/** Work on an index without a sign of life for this long has died. */
export const STUCK_MS = 15 * 60_000;
/** An update that failed is tried again by itself after this. */
const RETRY_MS = 60 * 60_000;

export const findIndex = (ctx: QueryCtx, projectId: Id<"projects">) =>
  ctx.db
    .query("codeIndexes")
    .withIndex("by_project", (q) => q.eq("projectId", projectId))
    .order("desc")
    .first();

/** Whether the project changed since the index was last brought up to date. */
export const isBehind = (index: CodeIndex, project: Doc<"projects">) =>
  index.syncedAt === undefined || project.updatedAt > index.syncedAt;

/**
 * Whether work on an index should start now. `asked` when somebody is waiting
 * for it: then a failure is no reason to hold off.
 */
export const isDue = (
  index: CodeIndex,
  project: Doc<"projects">,
  now: number,
  asked = false,
) => {
  if (project.deletedAt !== undefined || project.importStatus === "importing") {
    return false;
  }
  if (index.state === "building" || index.state === "updating") {
    return now - index.activeAt > STUCK_MS;
  }
  if (index.state === "failed") {
    // A build that failed waits for its owner; an update has another go.
    return (
      asked || (index.syncedAt !== undefined && now - index.activeAt > RETRY_MS)
    );
  }
  if (!isBehind(index, project)) return false;
  return (
    asked ||
    now - project.updatedAt >= QUIET_MS ||
    now - (index.indexedAt ?? 0) >= MAX_BEHIND_MS
  );
};

/** Marks an index as being worked on, so nothing else starts the same work. */
export const claimIndex = (ctx: MutationCtx, index: CodeIndex, now: number) =>
  ctx.db.patch(index._id, {
    state: index.syncedAt === undefined ? "building" : "updating",
    activeAt: now,
    checkedAt: now,
    error: undefined,
    waiting: undefined,
  });

/** Turns an index off at once; what it held goes in the background. */
export const removeIndexes = async (
  ctx: MutationCtx,
  projectId: Id<"projects">,
) => {
  const indexes = await ctx.db
    .query("codeIndexes")
    .withIndex("by_project", (q) => q.eq("projectId", projectId))
    .collect();
  for (const { _id: indexId } of indexes) {
    await ctx.db.delete(indexId);
    await ctx.scheduler.runAfter(0, internal.codeIndex.purge, { indexId });
  }
  return indexes.length > 0;
};

/** Takes deleted files out of the project's index, if it has one. */
export const forgetIndexed = async (
  ctx: MutationCtx,
  projectId: Id<"projects">,
  fileIds: Id<"files">[],
) => {
  if (fileIds.length === 0 || !(await findIndex(ctx, projectId))) return;
  await ctx.scheduler.runAfter(0, internal.codeIndex.forget, { fileIds });
};

/** What a file adds to its index's counts. */
export const countsOf = (row: Doc<"codeFiles"> | null) => ({
  files: row && row.pieces.length > 0 ? 1 : 0,
  pieces: row?.pieces.length ?? 0,
  leftOut: row?.leftOut ? 1 : 0,
});
