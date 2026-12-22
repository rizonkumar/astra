/**
 * Shell commands the agent runs in the user's browser WebContainer.
 *
 * The agent queues a command (`enqueue`, internal key) only while a tab with a
 * booted container is heart-beating for the project. That tab watches
 * `listQueued`, `claim`s each command atomically, streams its output with
 * `reportOutput` and finishes it through `/api/commands/complete`, which calls
 * `complete` and wakes the waiting agent run. A run that stops waiting marks
 * the command `timed_out` with `expire`.
 */
import { ConvexError, v } from "convex/values";

import type { Doc, Id } from "./_generated/dataModel";
import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { requireActiveRun } from "./lib/checkpoints";
import {
  MAX_CHECKS_PER_RUN,
  MAX_COMMANDS_PER_RUN,
  MAX_VIEWS_PER_RUN,
  RUNNER_STALE_MS,
  tailOutput,
} from "./lib/commands";
import {
  findProjectAccess,
  validateInternalKey,
  verifyProjectAccess,
} from "./lib/guards";
import { resolveWriteBranch } from "./lib/threadBranch";
import { getUpload } from "./lib/uploads";
import { commandKind, previewView } from "./schema";

const internalKey = v.string();

/** Queued commands looked at; a project has a few at most. */
const MAX_QUEUED = 100;

const budgetOf = (kind: Doc<"commands">["kind"]) =>
  kind === "check"
    ? MAX_CHECKS_PER_RUN
    : kind === "view"
      ? MAX_VIEWS_PER_RUN
      : MAX_COMMANDS_PER_RUN;

const getOwnedCommand = async (ctx: QueryCtx, commandId: Id<"commands">) => {
  const command = await ctx.db.get(commandId);
  if (!command) throw new ConvexError("Command not found");
  const { userId, project } = await verifyProjectAccess(
    ctx,
    command.projectId,
    "edit",
  );
  if ((command.userId ?? project.ownerId) !== userId) {
    throw new ConvexError("This command runs in someone else's browser");
  }
  return command;
};

const findRunner = (ctx: QueryCtx, projectId: Id<"projects">, userId: string) =>
  ctx.db
    .query("commandRunners")
    .withIndex("by_project_user", (q) =>
      q.eq("projectId", projectId).eq("userId", userId),
    )
    .unique();

/* ─────────────────────────────── Agent (server) ─────────────────────────────── */

/**
 * Queues a command for an agent run. Returns `no_runner` when no tab can run
 * it and `limit` once the run used its command budget.
 */
export const enqueue = mutation({
  args: {
    internalKey,
    projectId: v.id("projects"),
    messageId: v.id("messages"),
    runId: v.string(),
    command: v.string(),
    kind: v.optional(commandKind),
    view: v.optional(previewView),
    /** The thread's branch; checked against the run like its file writes. */
    branchId: v.optional(v.id("branches")),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const message = await requireActiveRun(ctx, args.projectId, args);
    await resolveWriteBranch(ctx, args.projectId, args.branchId, message);

    const project = await ctx.db.get(args.projectId);
    if (!project) throw new ConvexError("Project not found");
    // In the browser of whoever started the run, never someone else's.
    const userId = message.userId ?? project.ownerId;
    const runner = await findRunner(ctx, args.projectId, userId);
    if (!runner || Date.now() - runner.lastSeen > RUNNER_STALE_MS) {
      return { status: "no_runner" as const };
    }

    const previous = await ctx.db
      .query("commands")
      .withIndex("by_message", (q) => q.eq("messageId", args.messageId))
      .collect();
    const used = previous.filter(
      (c) => c.runId === args.runId && c.kind === args.kind,
    ).length;
    if (used >= budgetOf(args.kind)) {
      return { status: "limit" as const };
    }

    const commandId = await ctx.db.insert("commands", {
      projectId: args.projectId,
      userId,
      messageId: args.messageId,
      runId: args.runId,
      command: args.command,
      kind: args.kind,
      view: args.view,
      branchId: args.branchId,
      status: "queued",
      updatedAt: Date.now(),
    });
    return { status: "queued" as const, commandId };
  },
});

/** A command's current state, for the agent's fallback check between waits. */
export const getForServer = query({
  args: { internalKey, commandId: v.id("commands") },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    return ctx.db.get(args.commandId);
  },
});

/**
 * The end of a command is a sign of life of its run. Without it, a run quiet
 * for as long as the command took would count as dead the moment it ended.
 */
const countAsActivity = async (ctx: MutationCtx, command: Doc<"commands">) => {
  const message = await ctx.db.get(command.messageId);
  if (message?.status === "processing" && message.runId === command.runId) {
    await ctx.db.patch(message._id, { lastActivityAt: Date.now() });
  }
};

/** Gives up on a command the agent stopped waiting for; returns its final row. */
export const expire = mutation({
  args: { internalKey, commandId: v.id("commands") },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const command = await ctx.db.get(args.commandId);
    if (!command) throw new ConvexError("Command not found");
    if (command.status !== "queued" && command.status !== "running") {
      return command;
    }
    const patch = { status: "timed_out" as const, updatedAt: Date.now() };
    await ctx.db.patch(args.commandId, patch);
    await countAsActivity(ctx, command);
    return { ...command, ...patch };
  },
});

/**
 * Settles a running command for whoever ran it (called by the completion
 * route). `not_running` means it already settled, e.g. it timed out.
 */
export const complete = mutation({
  args: {
    internalKey,
    /** Whose browser reports it. */
    userId: v.string(),
    commandId: v.id("commands"),
    exitCode: v.number(),
    output: v.string(),
    imageId: v.optional(v.id("_storage")),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    const command = await ctx.db.get(args.commandId);
    const project = command && (await ctx.db.get(command.projectId));
    if (
      !command ||
      !project ||
      (command.userId ?? project.ownerId) !== args.userId
    ) {
      return { result: "not_found" as const };
    }
    if (command.status !== "running") return { result: "not_running" as const };

    const status: "completed" | "failed" =
      args.exitCode === 0 ? "completed" : "failed";
    const output = tailOutput(args.output);
    // Only an image they just uploaded to this project.
    const upload = args.imageId && (await getUpload(ctx, args.imageId));
    const imageId =
      command.kind === "view" &&
      upload &&
      upload.ownerId === args.userId &&
      upload.projectId === command.projectId &&
      !upload.consumed
        ? upload.storageId
        : undefined;
    if (upload && imageId) await ctx.db.patch(upload._id, { consumed: true });
    await ctx.db.patch(args.commandId, {
      status,
      exitCode: args.exitCode,
      output,
      imageId,
      updatedAt: Date.now(),
    });
    await countAsActivity(ctx, command);
    return { result: "settled" as const, status, output, imageId };
  },
});

/* ─────────────────────────────── Runner (browser) ─────────────────────────────── */

/** Reports that this tab's container can run commands for the project. */
export const heartbeat = mutation({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    const { userId } = await verifyProjectAccess(ctx, args.projectId, "edit");
    const runner = await findRunner(ctx, args.projectId, userId);
    if (runner) {
      await ctx.db.patch(runner._id, { lastSeen: Date.now() });
    } else {
      await ctx.db.insert("commandRunners", {
        projectId: args.projectId,
        userId,
        lastSeen: Date.now(),
      });
    }
  },
});

/** Commands waiting for a runner, oldest first. */
export const listQueued = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    const { userId, project } = await verifyProjectAccess(
      ctx,
      args.projectId,
      "edit",
    );
    const queued = await ctx.db
      .query("commands")
      .withIndex("by_project_status", (q) =>
        q.eq("projectId", args.projectId).eq("status", "queued"),
      )
      .take(MAX_QUEUED);
    return queued.filter(
      (command) => (command.userId ?? project.ownerId) === userId,
    );
  },
});

/**
 * Claims a queued command for this tab. Returns false if another tab got it
 * first or its agent run stopped (the command is then marked failed). A tab
 * must say it knows branches to get a branch's command, and which other kinds
 * it knows: one still running an older version of Flint would run a branch's
 * command against main's files, or a check as a shell command.
 */
export const claim = mutation({
  args: {
    commandId: v.id("commands"),
    knowsBranches: v.optional(v.boolean()),
    kinds: v.optional(v.array(v.string())),
  },
  handler: async (ctx, args) => {
    const command = await getOwnedCommand(ctx, args.commandId);
    if (command.status !== "queued") return false;
    if (command.branchId && !args.knowsBranches) return false;
    if (command.kind && !args.kinds?.includes(command.kind)) return false;
    // It would open the page and skip the clicks.
    if (command.view?.steps && !args.kinds?.includes("steps")) return false;

    const message = await ctx.db.get(command.messageId);
    if (message?.status !== "processing" || message.runId !== command.runId) {
      await ctx.db.patch(args.commandId, {
        status: "failed",
        output: "The agent run stopped before this command started.",
        updatedAt: Date.now(),
      });
      return false;
    }

    await ctx.db.patch(args.commandId, {
      status: "running",
      updatedAt: Date.now(),
    });
    return true;
  },
});

/** Streams the output tail of a running command to the work log. */
export const reportOutput = mutation({
  args: { commandId: v.id("commands"), output: v.string() },
  handler: async (ctx, args) => {
    const command = await getOwnedCommand(ctx, args.commandId);
    if (command.status !== "running") return;
    await ctx.db.patch(args.commandId, {
      output: tailOutput(args.output),
      updatedAt: Date.now(),
    });
  },
});

/** One command for the work log; null if it is gone or not the caller's. */
export const get = query({
  args: { commandId: v.id("commands") },
  handler: async (ctx, args) => {
    const command = await ctx.db.get(args.commandId);
    return command && (await findProjectAccess(ctx, command.projectId, "view"))
      ? command
      : null;
  },
});

/** A signed URL of the screenshot a view took; null when it has none. */
export const imageUrl = query({
  args: { commandId: v.id("commands") },
  handler: async (ctx, args) => {
    const command = await ctx.db.get(args.commandId);
    if (!command) throw new ConvexError("Command not found");
    await verifyProjectAccess(ctx, command.projectId, "view");
    return command.imageId ? ctx.storage.getUrl(command.imageId) : null;
  },
});

/** "18 passed", "2 failed" style counts from a test runner's output tail. */
const parseTestCounts = (output: string) => {
  const last = (pattern: RegExp) => {
    const matches = [...output.matchAll(pattern)];
    const match = matches[matches.length - 1];
    return match ? Number(match[1]) : null;
  };
  const passed = last(/(\d+)\s+(?:tests?\s+)?(?:passed|passing)\b/gi);
  const failed = last(/(\d+)\s+(?:tests?\s+)?(?:failed|failing)\b/gi);
  return passed === null && failed === null
    ? null
    : { passed: passed ?? 0, failed: failed ?? 0 };
};

/**
 * What a reply's commands amount to, for its settled summary line: how many
 * ran and, when one looks like a test run, its passed/failed counts.
 */
export const summaryByMessage = query({
  args: { messageId: v.id("messages") },
  handler: async (ctx, args) => {
    const message = await ctx.db.get(args.messageId);
    if (
      !message ||
      !(await findProjectAccess(ctx, message.projectId, "view"))
    ) {
      return null;
    }

    const rows = await ctx.db
      .query("commands")
      .withIndex("by_message", (q) => q.eq("messageId", args.messageId))
      .take(
        (MAX_COMMANDS_PER_RUN + MAX_CHECKS_PER_RUN + MAX_VIEWS_PER_RUN) * 2,
      );
    const commands = rows.filter((row) => !row.kind);
    let tests: { passed: number; failed: number } | null = null;
    for (const command of commands) {
      if (!/\btest\b|vitest|jest|mocha/.test(command.command)) continue;
      const counts = parseTestCounts(command.output ?? "");
      if (counts) tests = counts;
    }
    return { commands: commands.length, tests };
  },
});
