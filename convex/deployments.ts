/**
 * One-click deploy: hosting tokens (encrypted on the Next.js server, like
 * provider keys) and the per-project deploy history. The deploy itself runs
 * in an Inngest function (`src/features/deploy/server/deploy-function.ts`),
 * which calls the `*ForServer` functions with the internal key.
 */
import { ConvexError, v } from "convex/values";

import { mutation, query, type QueryCtx } from "./_generated/server";
import {
  validateInternalKey,
  verifyAuth,
  verifyProjectAccess,
} from "./lib/guards";
import { deployStatus, deployTarget } from "./schema";

const HISTORY_SIZE = 20;
const MAX_TOKEN_PAYLOAD = 4096;
const MAX_HINT = 8;
/** The log is a tail for the deploy dialog, not an archive. */
export const MAX_LOG_CHARS = 8000;
const MAX_NAME = 100;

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
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const name = args.name.trim().slice(0, MAX_NAME);
    if (!name) throw new ConvexError("Give the deploy a project name");
    const now = Date.now();
    return await ctx.db.insert("deployments", {
      projectId: args.projectId,
      ownerId: args.ownerId,
      target: args.target,
      name,
      framework: args.framework.slice(0, 40),
      status: "queued",
      createdAt: now,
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
    const fields = {
      status: rest.status,
      url: rest.url,
      inspectUrl: rest.inspectUrl,
      providerDeployId: rest.providerDeployId,
      siteId: rest.siteId,
      error: rest.error,
    };
    let nextLog = log ?? row.log;
    if (appendLog) {
      nextLog = `${nextLog ? `${nextLog}\n` : ""}${appendLog}`;
    }
    await ctx.db.patch("deployments", args.id, {
      ...Object.fromEntries(
        Object.entries(fields).filter(([, value]) => value !== undefined),
      ),
      ...(nextLog !== undefined && { log: nextLog.slice(-MAX_LOG_CHARS) }),
      ...(fields.error !== undefined && {
        error: fields.error.slice(0, 500),
      }),
      updatedAt: Date.now(),
    });
  },
});
