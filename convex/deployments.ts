/**
 * One-click deploy: hosting tokens (encrypted on the Next.js server, like
 * provider keys) and the per-project deploy history. The deploy itself runs
 * in an Inngest function (`src/features/deploy/server/deploy-function.ts`),
 * which calls the `*ForServer` functions with the internal key.
 */
import { ConvexError, v } from "convex/values";

import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  internalMutation,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import {
  findProjectAccess,
  getLiveThread,
  validateInternalKey,
  verifyAuth,
  verifyProjectAccess,
} from "./lib/guards";
import { cutText } from "./lib/text";
import {
  deployFailure,
  deployLogState,
  deploySettings,
  deployStatus,
  deployTarget,
} from "./schema";

const HISTORY_SIZE = 20;
/** The job writes every few seconds: one silent for this long is dead. */
const STALE_DEPLOY_MS = 15 * 60_000;
const MAX_TOKEN_PAYLOAD = 4096;
const MAX_HINT = 8;
/** The log is a tail for the deploy dialog, not an archive. */
export const MAX_LOG_CHARS = 8000;
const MAX_NAME = 100;
const HOST_LABEL = { vercel: "Vercel", netlify: "Netlify" } as const;

const findToken = (
  ctx: QueryCtx,
  ownerId: string,
  target: "vercel" | "netlify",
) =>
  ctx.db
    .query("deployTokens")
    .withIndex("by_owner_target", (q) =>
      q.eq("ownerId", ownerId).eq("target", target),
    )
    .unique();

/* ─────────────────────────────── signed-in user ─────────────────────────────── */

/** Which hosts have a token (hints only, never the token). */
export const tokens = query({
  args: {},
  handler: async (ctx) => {
    const identity = await verifyAuth(ctx);
    const rows = await Promise.all(
      (["vercel", "netlify"] as const).map((target) =>
        findToken(ctx, identity.subject, target),
      ),
    );
    return rows
      .filter((row) => row !== null)
      .map(({ target, hint, updatedAt }) => ({ target, hint, updatedAt }));
  },
});

export const removeToken = mutation({
  args: { target: deployTarget },
  handler: async (ctx, args) => {
    const identity = await verifyAuth(ctx);
    const row = await findToken(ctx, identity.subject, args.target);
    if (row) await ctx.db.delete("deployTokens", row._id);
  },
});

/** The project's latest deploys, newest first. */
export const list = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    await verifyProjectAccess(ctx, args.projectId);
    return await ctx.db
      .query("deployments")
      .withIndex("by_project_created", (q) => q.eq("projectId", args.projectId))
      .order("desc")
      .take(HISTORY_SIZE);
  },
});

/**
 * A thread a fix can go to: deploys publish the project's main files, so one
 * that works on a branch would fix something else.
 */
const canFix = (thread: Doc<"conversations"> | null, projectId: string) =>
  thread !== null &&
  thread.projectId === projectId &&
  thread.archivedAt === undefined &&
  !thread.onBranch &&
  !thread.branchId &&
  !thread.review;

/**
 * Picks the thread that fixes a failed deploy: the one already on it, else
 * the one that fixed an earlier deploy of this project, else a new one.
 */
export const startFix = mutation({
  args: { id: v.id("deployments") },
  returns: v.id("conversations"),
  handler: async (ctx, args): Promise<Id<"conversations">> => {
    const row = await ctx.db.get("deployments", args.id);
    if (!row) throw new ConvexError("This deploy was removed");
    const { userId } = await verifyProjectAccess(ctx, row.projectId);
    if (row.status !== "error") {
      throw new ConvexError("This deploy didn't fail");
    }

    const recent = await ctx.db
      .query("deployments")
      .withIndex("by_project_created", (q) => q.eq("projectId", row.projectId))
      .order("desc")
      .take(HISTORY_SIZE);
    const candidates = new Set(
      [row, ...recent].flatMap(({ fixThreadId }) => fixThreadId ?? []),
    );
    let threadId: Id<"conversations"> | null = null;
    for (const candidate of candidates) {
      if (canFix(await getLiveThread(ctx, candidate), row.projectId)) {
        threadId = candidate;
        break;
      }
    }
    const now = Date.now();
    threadId ??= await ctx.db.insert("conversations", {
      projectId: row.projectId,
      ownerId: userId,
      title: `Fix the ${HOST_LABEL[row.target]} deploy`,
      updatedAt: now,
    });
    await ctx.db.patch("deployments", row._id, {
      fixThreadId: threadId,
      fixRequestedAt: now,
    });
    return threadId;
  },
});

/** How far the fix for a failed deploy is; null when none was asked for. */
export const fixState = query({
  args: { id: v.id("deployments") },
  handler: async (ctx, args) => {
    const row = await ctx.db.get("deployments", args.id);
    if (!row?.fixThreadId || row.fixRequestedAt === undefined) return null;
    const { fixThreadId: threadId, fixRequestedAt } = row;
    if (!(await findProjectAccess(ctx, row.projectId, "own"))) return null;
    const thread = await getLiveThread(ctx, threadId);
    if (!thread) return null;

    // The first message, not the reply: a streaming reply changes all the time.
    const sent = await ctx.db
      .query("messages")
      .withIndex("by_conversation", (q) =>
        q.eq("conversationId", threadId).gt("_creationTime", fixRequestedAt),
      )
      .first();
    let state: "waiting" | "working" | "done" | "stopped";
    if (!sent) state = "waiting";
    else if (thread.status === "processing") state = "working";
    else if (thread.status === "completed") state = "done";
    else state = "stopped";
    return { threadId, state };
  },
});

/* ─────────────────────────────── trusted server ─────────────────────────────── */

export const getTokenForServer = query({
  args: { internalKey: v.string(), ownerId: v.string(), target: deployTarget },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const row = await findToken(ctx, args.ownerId, args.target);
    return row?.encryptedToken ?? null;
  },
});

export const upsertTokenForServer = mutation({
  args: {
    internalKey: v.string(),
    ownerId: v.string(),
    target: deployTarget,
    encryptedToken: v.string(),
    hint: v.string(),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    if (
      args.encryptedToken.length > MAX_TOKEN_PAYLOAD ||
      args.hint.length > MAX_HINT
    ) {
      throw new ConvexError("Token payload too large");
    }
    const existing = await findToken(ctx, args.ownerId, args.target);
    const fields = {
      encryptedToken: args.encryptedToken,
      hint: args.hint,
      updatedAt: Date.now(),
    };
    if (existing) {
      await ctx.db.patch("deployTokens", existing._id, fields);
    } else {
      await ctx.db.insert("deployTokens", {
        ownerId: args.ownerId,
        target: args.target,
        ...fields,
      });
    }
  },
});

export const createForServer = mutation({
  args: {
    internalKey: v.string(),
    projectId: v.id("projects"),
    ownerId: v.string(),
    target: deployTarget,
    name: v.string(),
    framework: v.string(),
    settings: v.optional(deploySettings),
    includeEnv: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const name = cutText(args.name.trim(), 0, MAX_NAME);
    if (!name) throw new ConvexError("Give the deploy a project name");
    const now = Date.now();
    const id = await ctx.db.insert("deployments", {
      projectId: args.projectId,
      ownerId: args.ownerId,
      target: args.target,
      name,
      framework: args.framework.slice(0, 40),
      settings: args.settings,
      includeEnv: args.includeEnv,
      status: "queued",
      createdAt: now,
      updatedAt: now,
    });
    await ctx.scheduler.runAfter(STALE_DEPLOY_MS, internal.deployments.expire, {
      id,
    });
    return id;
  },
});

/** The newest ones looked at: a stuck one keeps others from starting. */
const NEWEST = 3;

/** Ends the project's deploys that died, also from before `expire` was there. */
export const expireStale = async (
  ctx: MutationCtx,
  projectId: Id<"projects">,
) => {
  const newest = await ctx.db
    .query("deployments")
    .withIndex("by_project_created", (q) => q.eq("projectId", projectId))
    .order("desc")
    .take(NEWEST);
  for (const row of newest) {
    const isStale = Date.now() - row.updatedAt >= STALE_DEPLOY_MS;
    if (!isUnfinished(row) || !isStale) continue;
    await ctx.scheduler.runAfter(0, internal.deployments.expire, {
      id: row._id,
    });
  }
};

const isUnfinished = ({ status }: Doc<"deployments">) =>
  status === "queued" || status === "uploading" || status === "building";

/** Ends a deploy whose job died without a word: the dialog waits for it. */
export const expire = internalMutation({
  args: { id: v.id("deployments") },
  handler: async (ctx, { id }) => {
    const row = await ctx.db.get("deployments", id);
    if (!row || !isUnfinished(row)) return;
    const now = Date.now();
    // A project's deploys run one at a time, so a queued one may be waiting.
    const before =
      row.status === "queued"
        ? await ctx.db
            .query("deployments")
            .withIndex("by_project_created", (q) =>
              q.eq("projectId", row.projectId).lt("createdAt", row.createdAt),
            )
            .order("desc")
            .take(HISTORY_SIZE)
        : [];
    const heard = Math.max(
      row.updatedAt,
      ...before.filter(isUnfinished).map(({ updatedAt }) => updatedAt),
    );
    const left = heard + STALE_DEPLOY_MS - now;
    if (left > 0) {
      await ctx.scheduler.runAfter(left, internal.deployments.expire, { id });
      return;
    }
    await ctx.db.patch("deployments", id, {
      status: "error",
      error: "The deploy was interrupted.",
      // Once the host has it, it may go live without us.
      failure: row.providerDeployId ? "timeout" : "unreachable",
      updatedAt: now,
    });
  },
});

export const getForServer = query({
  args: { internalKey: v.string(), id: v.id("deployments") },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    return await ctx.db.get("deployments", args.id);
  },
});

/** The Netlify site this project deployed to last, so redeploys reuse it. */
export const lastSiteForServer = query({
  args: { internalKey: v.string(), projectId: v.id("projects") },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const recent = await ctx.db
      .query("deployments")
      .withIndex("by_project_target_created", (q) =>
        q.eq("projectId", args.projectId).eq("target", "netlify"),
      )
      .order("desc")
      .take(HISTORY_SIZE);
    return recent.find((row) => row.siteId)?.siteId ?? null;
  },
});

export const updateForServer = mutation({
  args: {
    internalKey: v.string(),
    id: v.id("deployments"),
    status: v.optional(deployStatus),
    url: v.optional(v.string()),
    inspectUrl: v.optional(v.string()),
    providerDeployId: v.optional(v.string()),
    siteId: v.optional(v.string()),
    /** Replaces the log tail. */
    log: v.optional(v.string()),
    /** Appended to the log tail (one or more lines). */
    appendLog: v.optional(v.string()),
    error: v.optional(v.string()),
    failure: v.optional(deployFailure),
    logState: v.optional(deployLogState),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const row = await ctx.db.get("deployments", args.id);
    if (!row) return;
    // A finished deploy stays finished (late polls can't reopen it).
    if (row.status === "ready" || row.status === "error") {
      if (args.status && args.status !== row.status) return;
    }
    const { appendLog, log, ...rest } = args;
    // What failed first is the reason; what went wrong after it isn't.
    if (row.status === "error" && rest.status === "error" && row.error) {
      delete rest.error;
    }
    // A log that was read stays, though another read of it failed.
    if (row.logState === "ready" && rest.logState !== "ready") {
      delete rest.logState;
    }
    const fields = {
      status: rest.status,
      url: rest.url,
      inspectUrl: rest.inspectUrl,
      providerDeployId: rest.providerDeployId,
      siteId: rest.siteId,
      error: rest.error,
      failure: rest.failure,
      logState: rest.logState,
    };
    let nextLog = log ?? row.log;
    if (appendLog) {
      nextLog = `${nextLog ? `${nextLog}\n` : ""}${appendLog}`;
    }
    await ctx.db.patch("deployments", args.id, {
      ...Object.fromEntries(
        Object.entries(fields).filter(([, value]) => value !== undefined),
      ),
      ...(nextLog !== undefined && { log: cutText(nextLog, -MAX_LOG_CHARS) }),
      ...(fields.error !== undefined && {
        error: cutText(fields.error, 0, 500),
      }),
      updatedAt: Date.now(),
    });
  },
});
