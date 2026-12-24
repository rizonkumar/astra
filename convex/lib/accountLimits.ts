/**
 * What one account may keep: a number of projects and a total size. The
 * defaults can be changed with FLINT_MAX_PROJECTS and FLINT_MAX_STORAGE_MB in
 * the Convex environment.
 *
 * Each project has a `projectSizes` row with the size of its files and
 * uploaded images. Large additions are added to it as they happen, and
 * `storage.measure` replaces it with the exact size now and then, so small
 * edits and deletes need no bookkeeping. File history isn't counted: it is
 * capped per file, and nobody can clear it.
 */
import { ConvexError } from "convex/values";

import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

const MB = 1024 * 1024;

export const fromEnv = (value: string | undefined, fallback: number) => {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : fallback;
};

export const maxProjects = () => fromEnv(process.env.FLINT_MAX_PROJECTS, 100);
export const maxStorageBytes = () =>
  fromEnv(process.env.FLINT_MAX_STORAGE_MB, 500) * MB;

/** Text that grows by less than this waits for the next measurement. */
const SMALL_CHANGE = 10_000;
/** Deletes often come in a row; they are measured together. */
const MEASURE_DELAY_MS = 5_000;

/** How many projects someone owns, deleted ones too until they are gone. */
export const countProjects = async (ctx: QueryCtx, ownerId: string) =>
  (
    await ctx.db
      .query("projects")
      .withIndex("by_owner", (q) => q.eq("ownerId", ownerId))
      .take(maxProjects())
  ).length;

/** Throws when someone has as many projects as an account may have. */
export const assertProjectRoom = async (ctx: QueryCtx, ownerId: string) => {
  const max = maxProjects();
  if ((await countProjects(ctx, ownerId)) >= max) {
    throw new ConvexError(
      `You have ${max} projects, the most an account can have. Delete one and empty Recently deleted (Settings → Account) to make room.`,
    );
  }
};

export const usedStorage = async (ctx: QueryCtx, ownerId: string) => {
  let bytes = 0;
  const rows = ctx.db
    .query("projectSizes")
    .withIndex("by_owner", (q) => q.eq("ownerId", ownerId));
  for await (const row of rows) bytes += row.bytes;
  return bytes;
};

export const getSize = (ctx: QueryCtx, projectId: Id<"projects">) =>
  ctx.db
    .query("projectSizes")
    .withIndex("by_project", (q) => q.eq("projectId", projectId))
    .unique();

/** Throws when `adding` more bytes don't fit in someone's storage. */
export const assertStorageRoom = async (
  ctx: QueryCtx,
  ownerId: string,
  adding = 1,
) => {
  const max = maxStorageBytes();
  if ((await usedStorage(ctx, ownerId)) + adding > max) {
    throw new ConvexError(
      `Storage is full: the owner's projects can hold ${Math.round(max / MB)} MB. Delete files or projects you don't need, and empty Recently deleted.`,
    );
  }
};

/** Adds to a project's size; throws when its owner has no room for it. */
export const takeStorage = async (
  ctx: MutationCtx,
  projectId: Id<"projects">,
  bytes: number,
) => {
  if (bytes <= 0) return;
  const project = await ctx.db.get(projectId);
  if (!project) return;
  await assertStorageRoom(ctx, project.ownerId, bytes);
  const size = await getSize(ctx, projectId);
  if (size) await ctx.db.patch(size._id, { bytes: size.bytes + bytes });
  else {
    await ctx.db.insert("projectSizes", {
      projectId,
      ownerId: project.ownerId,
      bytes,
    });
  }
};

/** Takes something that was deleted off a project's size. */
export const freeStorage = async (
  ctx: MutationCtx,
  projectId: Id<"projects">,
  bytes: number,
) => {
  const size = await getSize(ctx, projectId);
  if (size) {
    await ctx.db.patch(size._id, { bytes: Math.max(0, size.bytes - bytes) });
  }
};

/** `takeStorage` for a text that was written, when it grew by much. */
export const takeText = async (
  ctx: MutationCtx,
  projectId: Id<"projects">,
  after: string,
  before = "",
) => {
  const grown = after.length - before.length;
  if (grown >= SMALL_CHANGE) await takeStorage(ctx, projectId, grown);
};

/** Has a project measured in a moment, after something was deleted from it. */
export const measureSoon = async (
  ctx: MutationCtx,
  projectId: Id<"projects">,
) => {
  const size = await getSize(ctx, projectId);
  if (!size || size.measuring) return;
  await ctx.db.patch(size._id, { measuring: true });
  await ctx.scheduler.runAfter(MEASURE_DELAY_MS, internal.storage.measure, {
    projectId,
    of: "files",
    cursor: null,
    bytes: 0,
  });
};
