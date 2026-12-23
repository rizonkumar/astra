/**
 * Taking back a revert. A revert records what it did as steps; undoing it
 * plays them backwards, all or nothing: if anything it touched has changed
 * since, nothing is undone. Kept for an hour, which outlasts the toast.
 */
import { ConvexError, type Infer } from "convex/values";

import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import type { revertStep } from "../schema";
import { getEntry, recount } from "./branches";
import { restoreEntry, trashTree } from "./fileTrash";
import { hasChildren } from "./files";
import { gitBlobSha } from "./git";
import { ensureFolder } from "./paths";
import { recordVersion } from "./versions";

export type RevertStep = Infer<typeof revertStep>;

const KEPT_MS = 60 * 60_000;

const changedSince = () =>
  new ConvexError("This changed since, so it can't be undone.");

/** What a text step or branch step compares the current state with. */
export const fingerprint = (value: unknown) =>
  gitBlobSha(JSON.stringify(value) ?? "");

/** The fields of a branch row an undo compares and puts back. */
export const branchRowState = (row: Doc<"branchFiles">) => ({
  kind: row.kind,
  content: row.content,
  agentContent: row.agentContent,
  baseExisted: row.baseExisted,
  baseContent: row.baseContent,
  keptIds: row.keptIds,
});

/** Saves the steps of a revert; null when it changed nothing. */
export const saveRevert = async (
  ctx: MutationCtx,
  projectId: Id<"projects">,
  steps: RevertStep[],
) => {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity || steps.length === 0) return null;
  const revertId = await ctx.db.insert("reverts", {
    projectId,
    userId: identity.subject,
  });
  for (const step of steps) {
    await ctx.db.insert("revertSteps", { revertId, projectId, step });
  }
  await ctx.scheduler.runAfter(KEPT_MS, internal.checkpoints.forgetRevert, {
    revertId,
  });
  return revertId;
};

export const deleteRevert = async (
  ctx: MutationCtx,
  revertId: Id<"reverts">,
) => {
  const rows = ctx.db
    .query("revertSteps")
    .withIndex("by_revert", (q) => q.eq("revertId", revertId));
  for await (const row of rows) await ctx.db.delete(row._id);
  if (await ctx.db.get(revertId)) await ctx.db.delete(revertId);
};

const fileAsLeft = async (
  ctx: MutationCtx,
  fileId: Id<"files">,
  left: string,
) => {
  const file = await ctx.db.get(fileId);
  if (!file || (await fingerprint(file.content ?? "")) !== left) {
    throw changedSince();
  }
  return file;
};

const applyStep = async (
  ctx: MutationCtx,
  projectId: Id<"projects">,
  step: RevertStep,
) => {
  switch (step.kind) {
    case "checkpoint": {
      const checkpoint = await ctx.db.get(step.id);
      if (!checkpoint || checkpoint.status !== step.left) throw changedSince();
      await ctx.db.patch(step.id, {
        status: step.status,
        keptIds: step.keptIds,
        keptHunks: step.keptHunks,
        undoneHunks: step.undoneHunks,
        updatedAt: Date.now(),
      });
      return;
    }
    case "text": {
      const file = await fileAsLeft(ctx, step.fileId, step.left);
      await recordVersion(ctx, file, step.content, "restore");
      await ctx.db.patch(file._id, {
        content: step.content,
        updatedAt: Date.now(),
      });
      return;
    }
    case "removed": {
      const entry = await ctx.db.get(step.trashId);
      if (!entry) throw changedSince();
      await restoreEntry(ctx, entry, { exact: true });
      return;
    }
    case "restored": {
      const file = await fileAsLeft(ctx, step.fileId, step.left);
      await trashTree(ctx, file, undefined, step.messageId);
      return;
    }
    case "folderAdded": {
      const folder = await ctx.db.get(step.fileId);
      if (folder && !(await hasChildren(ctx, folder))) {
        await ctx.db.delete(folder._id);
      }
      return;
    }
    case "folderRemoved": {
      await ensureFolder(ctx, projectId, step.path);
      return;
    }
    case "branchRow": {
      const branch = await ctx.db.get(step.branchId);
      if (branch?.status !== "open") throw changedSince();
      const current = await getEntry(ctx, branch._id, step.path);
      const state = current ? branchRowState(current) : null;
      if ((await fingerprint(state)) !== step.left) throw changedSince();
      if (current) await ctx.db.delete(current._id);
      if (step.row) {
        await ctx.db.insert("branchFiles", {
          ...step.row,
          branchId: branch._id,
          projectId,
          path: step.path,
          updatedAt: Date.now(),
        });
      }
      await recount(ctx, branch, { grew: false });
    }
  }
};

/** Plays a revert's steps backwards, then forgets it. */
export const applyRevert = async (ctx: MutationCtx, revert: Doc<"reverts">) => {
  const rows = await ctx.db
    .query("revertSteps")
    .withIndex("by_revert", (q) => q.eq("revertId", revert._id))
    .collect();
  for (const row of rows.reverse()) {
    await applyStep(ctx, revert.projectId, row.step);
  }
  await deleteRevert(ctx, revert._id);
};
