/**
 * "Apply" on a code block in a reply: writes the block to the file it names
 * as a change of that reply, so it is reviewed like the agent's own edits
 * (per-hunk Keep / Undo in the editor, the reply's changed files, Undo all).
 */
import { ConvexError, v } from "convex/values";

import { mutation } from "./_generated/server";
import { takeText } from "./lib/accountLimits";
import { requireOpenBranch, writeBranchFile } from "./lib/branches";
import { fitsInRow, snapshotPath } from "./lib/checkpoints";
import { assertValidName, touchProject } from "./lib/files";
import { verifyProjectAccess } from "./lib/guards";
import {
  ensureFolder,
  normalizePath,
  resolvePath,
  splitPath,
} from "./lib/paths";
import { recordVersion } from "./lib/versions";

/** Larger blocks are not code anyone pastes into a reply. */
const MAX_APPLY_CHARS = 400_000;

export const apply = mutation({
  args: {
    messageId: v.id("messages"),
    path: v.string(),
    content: v.string(),
  },
  handler: async (ctx, args) => {
    const message = await ctx.db.get(args.messageId);
    if (!message || message.role !== "assistant") {
      throw new ConvexError("Reply not found");
    }
    await verifyProjectAccess(ctx, message.projectId, "edit");
    if (message.status === "processing") {
      throw new ConvexError("Wait for the reply to finish before applying it.");
    }
    if (args.content.length > MAX_APPLY_CHARS) {
      throw new ConvexError("This block is too large to apply.");
    }
    const path = normalizePath(args.path);
    if (!path) throw new ConvexError("This block names no file.");
    assertValidName(splitPath(path).name);
    const projectId = message.projectId;

    // A branch thread's changes go to its branch, like its runs' do.
    const conversation = await ctx.db.get(message.conversationId);
    if (conversation?.onBranch && conversation.branchId) {
      const branch = await requireOpenBranch(
        ctx,
        projectId,
        conversation.branchId,
      );
      await writeBranchFile(ctx, branch, path, args.content, {
        agent: true,
        run: message._id,
      });
      return { path, branch: true };
    }

    const node = await resolvePath(ctx, projectId, path);
    if (node?.type === "folder") {
      throw new ConvexError(`"${path}" is a folder, not a file.`);
    }
    if (node?.storageId) {
      throw new ConvexError(`"${path}" is a binary file and can't be edited.`);
    }
    if (node && (node.content ?? "") === args.content) {
      return { path, branch: false, unchanged: true };
    }

    const existing = await ctx.db
      .query("checkpoints")
      .withIndex("by_message_path", (q) =>
        q.eq("messageId", message._id).eq("path", path),
      )
      .first();
    const now = Date.now();
    const before =
      existing?.status === "pending" ? existing.before : node?.content;
    // Too large to keep twice: then it is compared with the file as it is.
    const finalContent = fitsInRow(before, args.content)
      ? args.content
      : undefined;
    if (existing?.status === "pending") {
      // The reply already has open changes here: review all of them against
      // the file before the reply, so none is taken as kept unseen.
      await ctx.db.patch(existing._id, {
        finalContent,
        keptIds: [],
        updatedAt: now,
      });
    } else if (existing) {
      // Its earlier review closed: this is a new change from the file now.
      await ctx.db.patch(existing._id, {
        before: node ? (node.content ?? "") : undefined,
        existedBefore: node !== null,
        finalContent,
        status: "pending",
        keptIds: [],
        keptHunks: undefined,
        undoneHunks: undefined,
        updatedAt: now,
      });
    } else {
      await ctx.db.insert("checkpoints", {
        projectId,
        conversationId: message.conversationId,
        messageId: message._id,
        path,
        before: node ? (node.content ?? "") : undefined,
        existedBefore: node !== null,
        status: "pending",
        finalContent,
        updatedAt: now,
      });
    }

    await takeText(ctx, projectId, args.content, node?.content);
    if (node) {
      await recordVersion(ctx, node, args.content, "agent");
      await ctx.db.patch(node._id, { content: args.content, updatedAt: now });
    } else {
      const { parentPath, name } = splitPath(path);
      // Folders made for it are recorded, so undoing the file removes them.
      const parentId = await ensureFolder(
        ctx,
        projectId,
        parentPath,
        (folder) => snapshotPath(ctx, message, folder, "folder"),
      );
      const fileId = await ctx.db.insert("files", {
        projectId,
        parentId,
        name,
        type: "file",
        content: args.content,
        updatedAt: now,
      });
      const created = await ctx.db.get(fileId);
      if (created) await recordVersion(ctx, created, args.content, "agent");
    }
    await touchProject(ctx, projectId, now);
    return { path, branch: false };
  },
});
