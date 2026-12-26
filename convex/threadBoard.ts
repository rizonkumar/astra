/**
 * Read models for the Agent layout's chrome: the status-grouped thread list
 * ("In progress" / "Ready for review"), per-thread diff stats and the
 * project's background commands. Everything here reads through indexes and
 * is capped, so the sidebar stays cheap to keep subscribed.
 */
import { v } from "convex/values";

import type { Doc, Id } from "./_generated/dataModel";
import { query, type QueryCtx } from "./_generated/server";
import { changeKindOf } from "./lib/branches";
import {
  findProjectAccess,
  getLiveProject,
  getLiveThread,
  verifyProjectAccess,
} from "./lib/guards";
import { resolvePath } from "./lib/paths";
import { cutText } from "./lib/text";
import { promptStart } from "./lib/threads";

/** Threads the status view looks at (most recently active first). */
const BOARD_THREADS = 60;
/** Files counted for a run's +/− stat; runs rarely touch more. */
const MAX_STAT_FILES = 40;
/** Each side of a counted file is capped so a huge file stays cheap. */
const MAX_STAT_CHARS = 120_000;
const MAX_SUBTITLE = 120;
const BACKGROUND_TASKS = 20;

/** Past-tense activity → what the agent is doing now ("Edited" → "Editing"). */
const PRESENT: [RegExp, string][] = [
  [/^Edited /, "Editing "],
  [/^Read /, "Reading "],
  [/^Searched /, "Searching "],
  [/^Listed /, "Listing "],
  [/^Ran /, "Running "],
  [/^Checked /, "Checking "],
  [/^Looked at /, "Looking at "],
  [/^Created /, "Creating "],
  [/^Renamed /, "Renaming "],
  [/^Updated the plan$/, "Planning"],
];

const toPresent = (summary: string) => {
  for (const [pattern, replacement] of PRESENT) {
    if (pattern.test(summary)) return summary.replace(pattern, replacement);
  }
  return summary;
};

/** First meaningful line of a reply, without markdown syntax or code blocks. */
const firstLine = (text: string) => {
  let inCode = false;
  for (const raw of text.split("\n")) {
    if (/^\s*(```|~~~)/.test(raw)) {
      inCode = !inCode;
      continue;
    }
    if (inCode) continue;
    const line = raw
      .replace(/^[\s>#*\-+]+/, "")
      .replace(/[`*_~]/g, "")
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .trim();
    if (line.length > MAX_SUBTITLE) {
      return `${cutText(line, 0, MAX_SUBTITLE - 1).trimEnd()}…`;
    }
    if (line) return line;
  }
  return "";
};

const latestExchange = async (
  ctx: QueryCtx,
  conversationId: Id<"conversations">,
) => {
  const recent = await ctx.db
    .query("messages")
    .withIndex("by_conversation", (q) => q.eq("conversationId", conversationId))
    .order("desc")
    .take(2);
  const latest = (role: Doc<"messages">["role"]) =>
    recent.find((message) => message.role === role) ?? null;
  return { reply: latest("assistant"), prompt: latest("user") };
};

const latestReply = async (
  ctx: QueryCtx,
  conversationId: Id<"conversations">,
) => (await latestExchange(ctx, conversationId)).reply;

const describeRunning = ({ kind, command }: Doc<"commands">) => {
  if (kind === "check") return "Checking types";
  return `${kind === "view" ? "Looking at" : "Running"} ${command}`;
};

/** What a running reply is doing right now, in a few words. */
const liveStatus = async (ctx: QueryCtx, reply: Doc<"messages"> | null) => {
  if (!reply) return "Starting";
  const command = await ctx.db
    .query("commands")
    .withIndex("by_message", (q) => q.eq("messageId", reply._id))
    .order("desc")
    .first();
  if (command && (command.status === "running" || command.status === "queued"))
    return describeRunning(command);
  const step = reply.plan?.find((item) => item.status === "in_progress");
  const last = reply.toolActivity?.at(-1);
  if (last && last.tool !== "updatePlan") return toPresent(last.summary);
  if (step) return step.title;
  return "Thinking";
};

/** Subtitle for a finished thread: what the last reply said or why it stopped. */
const doneSummary = (reply: Doc<"messages"> | null) => {
  if (!reply) return "";
  if (reply.status === "failed" && reply.errorCode === "interrupted")
    return "Interrupted";
  if (reply.status === "failed" && reply.errorCode === "budget")
    return "Budget reached";
  if (reply.status === "failed")
    return reply.error ? firstLine(reply.error) : "Failed";
  if (reply.status === "cancelled") return "Stopped";
  return firstLine(reply.content);
};

/**
 * True when a running agent asked the user something still unanswered; a
 * stopped or failed run's open questions wait on nobody.
 */
const awaitsAnswer = (reply: Doc<"messages"> | null) => {
  if (reply?.status !== "processing") return false;
  const questions = reply.questions;
  return Boolean(questions?.items.length && !questions.answers);
};

/**
 * Where a thread stands, for the sidebar subtitle and the Board's columns:
 * working → needs_you → review (pending changes) → done / failed / stopped,
 * or interrupted when the run died without settling (see `runs.ts`), or
 * budget when it stopped at the monthly budget.
 */
export type ThreadState =
  | "working"
  | "needs_you"
  | "review"
  | "done"
  | "failed"
  | "interrupted"
  | "budget"
  | "stopped";

/** States a user can settle: finished ones that still ask for attention. */
const SETTLEABLE: ReadonlySet<ThreadState> = new Set([
  "review",
  "failed",
  "interrupted",
  "budget",
  "stopped",
]);

/** A thread's state before the user's "settled" mark is applied. */
const deriveThreadState = ({
  waiting,
  errorCode,
  running,
  status,
  reviewable,
}: {
  /** The run asked the user something still unanswered. */
  waiting: boolean;
  errorCode: Doc<"messages">["errorCode"];
  running: boolean;
  status: Doc<"conversations">["status"];
  reviewable: boolean;
}): ThreadState => {
  if (waiting) return "needs_you";
  if (running) return "working";
  if (status === "failed") {
    return errorCode === "interrupted" || errorCode === "budget"
      ? errorCode
      : "failed";
  }
  if (status === "cancelled") return "stopped";
  return reviewable ? "review" : "done";
};

/**
 * The signed-in user's recent threads with their state: finished ones with a
 * one-line summary and how many changed files still wait for review. A
 * running thread's reply is not read here: it is saved several times a second
 * while it streams, and each save would run this whole query again for every
 * open list. `live` says what one running thread is doing.
 */
export const board = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];

    const threads = await ctx.db
      .query("conversations")
      .withIndex("by_owner_updated", (q) => q.eq("ownerId", identity.subject))
      .order("desc")
      .take(BOARD_THREADS);

    return await Promise.all(
      threads
        .filter((thread) => thread.archivedAt === undefined)
        .map(async (thread) => {
          const running = thread.status === "processing";
          const { reply, prompt } = running
            ? { reply: null, prompt: null }
            : await latestExchange(ctx, thread._id);
          const branch = thread.branchId
            ? await ctx.db.get(thread.branchId)
            : null;
          // An open branch with changes waits for a merge, like a review.
          const branchReady =
            branch?.status === "open" && branch.changes > 0 && !running;
          const pending = running
            ? 0
            : await ctx.db
                .query("checkpoints")
                .withIndex("by_conversation", (q) =>
                  q.eq("conversationId", thread._id),
                )
                .order("desc")
                .take(MAX_STAT_FILES)
                .then(
                  (all) =>
                    all.filter((c) => !c.isFolder && c.status === "pending")
                      .length,
                );
          const derived = deriveThreadState({
            waiting: running && thread.awaitingAnswer === true,
            errorCode: reply?.errorCode,
            running,
            status: thread.status,
            reviewable: pending > 0 || branchReady,
          });
          // Settled by the user after its latest reply: it counts as done.
          const settled =
            thread.settledAt !== undefined &&
            // A retry keeps the reply and only starts it again.
            thread.settledAt >=
              Math.max(reply?._creationTime ?? 0, reply?.startedAt ?? 0) &&
            SETTLEABLE.has(derived);
          const state: ThreadState = settled ? "done" : derived;
          return {
            _id: thread._id,
            projectId: thread.projectId,
            title: thread.title,
            /** Set on tries at one task with different models. */
            modelRef: thread.modelRef ?? null,
            createdAt: thread._creationTime,
            updatedAt: thread.updatedAt,
            /** The start of it, to tell threads with the same title apart. */
            latestPrompt:
              thread.latestPrompt ??
              (prompt && promptStart(prompt.content)) ??
              null,
            state,
            pending,
            summary: running ? "" : doneSummary(reply),
            /** Null while running (see above). */
            modelId: reply?.modelId ?? null,
            pinned: thread.pinnedAt !== undefined,
            settled,
            /** Whether "Mark as settled" applies: it still asks for attention. */
            settleable: !settled && SETTLEABLE.has(derived),
            branch: branch
              ? {
                  _id: branch._id,
                  name: branch.name,
                  status: branch.status,
                  changes: branch.changes,
                  pr: branch.pr ?? null,
                }
              : null,
          };
        }),
    );
  },
});

/** What one running thread is doing right now, or null once it ended. */
export const live = query({
  args: { conversationId: v.id("conversations") },
  handler: async (ctx, args) => {
    const thread = await getLiveThread(ctx, args.conversationId);
    if (thread?.status !== "processing") return null;
    // As in `runStat`: its project may be deleted while the row shows.
    if (!(await getLiveProject(ctx, thread.projectId))) return null;
    await verifyProjectAccess(ctx, thread.projectId, "view");
    const reply = await latestReply(ctx, thread._id);
    return {
      activity: await liveStatus(ctx, reply),
      /** Plan progress, e.g. 2 of 5 steps done. */
      steps: reply?.plan?.length
        ? {
            done: reply.plan.filter((step) => step.status === "done").length,
            total: reply.plan.length,
          }
        : null,
    };
  },
});

/** Replies whose cost is added up per try. */
const MAX_COMPARED_REPLIES = 50;

/**
 * The tries at one task with different models that `conversationId` is one
 * of, oldest first, with how each is doing. Empty once only one is left.
 */
export const comparison = query({
  args: { conversationId: v.id("conversations") },
  handler: async (ctx, args) => {
    const thread = await getLiveThread(ctx, args.conversationId);
    if (!thread?.comparisonId) return [];
    await verifyProjectAccess(ctx, thread.projectId, "view");
    const { projectId, comparisonId } = thread;
    const tries = (
      await ctx.db
        .query("conversations")
        .withIndex("by_comparison", (q) => q.eq("comparisonId", comparisonId))
        .take(4)
    ).filter(
      (other) => other.projectId === projectId && other.deletedAt === undefined,
    );
    if (tries.length < 2) return [];

    return await Promise.all(
      tries.map(async (attempt) => {
        const messages = await ctx.db
          .query("messages")
          .withIndex("by_conversation", (q) =>
            q.eq("conversationId", attempt._id),
          )
          .order("desc")
          .take(MAX_COMPARED_REPLIES);
        const replies = messages.filter(({ role }) => role === "assistant");
        const reply = replies[0] ?? null;
        const branch = attempt.branchId
          ? await ctx.db.get(attempt.branchId)
          : null;
        const running = attempt.status === "processing";
        const costs = replies.flatMap(({ usage }) => usage?.costUsd ?? []);
        return {
          _id: attempt._id,
          modelRef: attempt.modelRef!,
          state: deriveThreadState({
            waiting: awaitsAnswer(reply),
            errorCode: reply?.errorCode,
            running,
            status: attempt.status,
            reviewable: branch?.status === "open" && branch.changes > 0,
          }),
          activity: running ? await liveStatus(ctx, reply) : null,
          /** What the model said it did, for reading side by side. */
          answer: running ? "" : (reply?.content ?? ""),
          error: reply?.error ?? null,
          branch: branch && {
            _id: branch._id,
            status: branch.status,
            changes: branch.changes,
          },
          /** Null when no reply's price is known (local models). */
          costUsd: costs.length
            ? costs.reduce((sum, cost) => sum + cost, 0)
            : null,
          tokens: replies.reduce(
            (sum, { usage }) =>
              sum + (usage ? usage.inputTokens + usage.outputTokens : 0),
            0,
          ),
          workedMs: replies.reduce(
            (sum, { startedAt, completedAt }) =>
              sum + (startedAt && completedAt ? completedAt - startedAt : 0),
            0,
          ),
        };
      }),
    );
  },
});

const attentionStatus = (thread: Doc<"conversations">) => {
  if (thread.status === "processing" && thread.awaitingAnswer) {
    return "waiting" as const;
  }
  if (thread.status === "failed" && thread.budgetReached) {
    return "budget" as const;
  }
  return thread.status!;
};

/** Threads notifications watch; runs in more at once are rare. */
const WATCHED_THREADS = 30;

const watchedThreads = async (ctx: QueryCtx) => {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return [];
  const threads = await ctx.db
    .query("conversations")
    .withIndex("by_owner_updated", (q) => q.eq("ownerId", identity.subject))
    .order("desc")
    .take(WATCHED_THREADS);
  return threads.filter(
    (thread) => thread.archivedAt === undefined && thread.status,
  );
};

/** Marked as settled after the last thing that happened in it. */
const isSettled = ({ settledAt, updatedAt }: Doc<"conversations">) =>
  settledAt !== undefined && settledAt >= updatedAt;

/**
 * What notifications need to know about the user's recent threads. Reads
 * only the threads themselves, which change when a run starts, asks or ends,
 * so every open tab can stay subscribed while replies stream.
 */
export const attention = query({
  args: {},
  handler: async (ctx) => {
    const threads = await watchedThreads(ctx);
    return threads.map((thread) => ({
      _id: thread._id,
      projectId: thread.projectId,
      title: thread.title,
      status: attentionStatus(thread),
      at: thread.updatedAt,
      settled: isSettled(thread),
    }));
  },
});

/** What a run asks, in its own words; an approval names the tool. */
const askedText = (reply: Doc<"messages">) =>
  firstLine(reply.questions?.items[0]?.question ?? "");

/**
 * What last happened in each of the user's recent threads: a run that
 * finished, failed or waits for them, newest first. The same threads as
 * `attention`, with a line from the reply; only read while the list is open.
 */
export const activity = query({
  args: {},
  handler: async (ctx) => {
    const threads = await watchedThreads(ctx);
    const events = await Promise.all(
      threads.map(async (thread) => {
        const status = attentionStatus(thread);
        // A reply that still runs is saved many times a second: not read here.
        if (status === "processing" || status === "cancelled") return null;
        const [reply, access] = await Promise.all([
          latestReply(ctx, thread._id),
          findProjectAccess(ctx, thread.projectId, "view"),
        ]);
        if (!reply || !access) return null;
        // A fork that never ran: its replies are copies.
        const settled = isSettled(thread);
        if (settled && reply.sentAt !== undefined) return null;
        const waiting = status === "waiting";
        return {
          _id: thread._id,
          projectId: thread.projectId,
          projectName: access.project.name,
          title: thread.title,
          status:
            reply.errorCode === "interrupted" && status === "failed"
              ? ("interrupted" as const)
              : status,
          /** It asks to run something, rather than a question. */
          approval: waiting && reply.questions?.approval !== undefined,
          summary: waiting ? askedText(reply) : doneSummary(reply),
          scheduled: thread.scheduleId !== undefined,
          /** The reply to open the thread at; a question is at its end. */
          messageId: waiting ? null : reply._id,
          at: thread.updatedAt,
          /** When the run ended; going back in a thread changes only `at`. */
          happenedAt: waiting
            ? thread.updatedAt
            : (reply.completedAt ?? thread.updatedAt),
          settled,
        };
      }),
    );
    return events.filter((event) => event !== null);
  },
});

/** Lines added and removed between two versions, ignoring order (cheap). */
const lineDelta = (before: string | undefined, after: string | undefined) => {
  const counts = new Map<string, number>();
  for (const line of before ? before.slice(0, MAX_STAT_CHARS).split("\n") : [])
    counts.set(line, (counts.get(line) ?? 0) + 1);
  let added = 0;
  for (const line of after ? after.slice(0, MAX_STAT_CHARS).split("\n") : []) {
    const left = counts.get(line) ?? 0;
    if (left > 0) counts.set(line, left - 1);
    else added += 1;
  }
  let removed = 0;
  for (const left of counts.values()) removed += left;
  return { added, removed };
};

/** +/− line counts for the files a thread's latest file-changing run touched. */
export const runStat = query({
  args: { conversationId: v.id("conversations") },
  handler: async (ctx, args) => {
    const conversation = await ctx.db.get(args.conversationId);
    if (!conversation) return null;
    // The sidebar lists threads of every project, and one may be deleted
    // while it shows: no numbers then, not an error that takes the page down.
    if (!(await getLiveProject(ctx, conversation.projectId))) return null;
    await verifyProjectAccess(ctx, conversation.projectId, "view");

    // A branch thread: its open branch against main, from the layer's rows.
    const branch = conversation.branchId
      ? await ctx.db.get(conversation.branchId)
      : null;
    if (branch) {
      if (branch.status !== "open" || branch.changes === 0) return null;
      const rows = await ctx.db
        .query("branchFiles")
        .withIndex("by_branch_path", (q) => q.eq("branchId", branch._id))
        .take(MAX_STAT_FILES);
      let added = 0;
      let removed = 0;
      for (const row of rows) {
        if (!changeKindOf(row)) continue;
        const delta = lineDelta(
          row.baseExisted ? row.baseContent : undefined,
          row.kind === "file" ? (row.content ?? "") : undefined,
        );
        added += delta.added;
        removed += delta.removed;
      }
      return { added, removed, pending: branch.changes };
    }

    const latest = await ctx.db
      .query("checkpoints")
      .withIndex("by_conversation", (q) =>
        q.eq("conversationId", args.conversationId),
      )
      .order("desc")
      .first();
    if (!latest) return null;

    const checkpoints = await ctx.db
      .query("checkpoints")
      .withIndex("by_message", (q) => q.eq("messageId", latest.messageId))
      .take(MAX_STAT_FILES);

    let added = 0;
    let removed = 0;
    let pending = 0;
    for (const checkpoint of checkpoints) {
      if (checkpoint.isFolder || checkpoint.status === "reverted") continue;
      if (checkpoint.status === "pending") pending += 1;
      const current = await resolvePath(
        ctx,
        checkpoint.projectId,
        checkpoint.path,
      );
      const now =
        current?.type === "file" && !current.storageId
          ? (current.content ?? "")
          : undefined;
      // What the run left, not later edits (older runs recorded nothing).
      const after =
        checkpoint.finalContent === undefined
          ? now
          : (checkpoint.finalContent ?? undefined);
      const delta = lineDelta(
        checkpoint.existedBefore ? checkpoint.before : undefined,
        after,
      );
      added += delta.added;
      removed += delta.removed;
    }
    return { added, removed, pending };
  },
});

/** Agent commands queued or running in the project's browser runtime. */
export const backgroundTasks = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    await verifyProjectAccess(ctx, args.projectId, "view");
    const [running, queued] = await Promise.all(
      (["running", "queued"] as const).map((status) =>
        ctx.db
          .query("commands")
          .withIndex("by_project_status", (q) =>
            q.eq("projectId", args.projectId).eq("status", status),
          )
          .take(BACKGROUND_TASKS),
      ),
    );
    return [...running, ...queued].map((command) => ({
      _id: command._id,
      command: command.command,
      status: command.status,
      updatedAt: command.updatedAt,
    }));
  },
});
