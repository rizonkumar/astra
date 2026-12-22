/**
 * The database a project's owner connected: their own, at Supabase or Neon.
 * The Next.js server encrypts the connection string (`src/lib/crypto.ts`);
 * Convex never sees it. Like environment variables it stays with the owner:
 * members of the project, copies, shares and exports don't get it.
 */
import { ConvexError, v } from "convex/values";

import type { Id } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { validateInternalKey, verifyProjectAccess } from "./lib/guards";
import { databaseProvider } from "./schema";

const MAX_TEXT = 255;
const MAX_PAYLOAD = 10_000;

const findDatabase = (ctx: QueryCtx, projectId: Id<"projects">) =>
  ctx.db
    .query("projectDatabases")
    .withIndex("by_project", (q) => q.eq("projectId", projectId))
    .unique();

/** What the project is connected to; null when it isn't. */
export const summary = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    await verifyProjectAccess(ctx, args.projectId);
    const row = await findDatabase(ctx, args.projectId);
    if (!row) return null;
    const { provider, host, database, connectedAt, changedAt } = row;
    return { provider, host, database, connectedAt, changedAt };
  },
});

/** The encrypted connection, only for the person who owns the project. */
export const getForServer = query({
  args: {
    internalKey: v.string(),
    ownerId: v.string(),
    projectId: v.id("projects"),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const project = await ctx.db.get("projects", args.projectId);
    if (!project || project.ownerId !== args.ownerId) return null;
    const row = await findDatabase(ctx, args.projectId);
    return (
      row && {
        provider: row.provider,
        host: row.host,
        encrypted: row.encrypted,
        connectedAt: row.connectedAt,
      }
    );
  },
});

/** Connects a database, replacing the one there was; null disconnects it. */
export const setForServer = mutation({
  args: {
    internalKey: v.string(),
    ownerId: v.string(),
    projectId: v.id("projects"),
    connection: v.union(
      v.null(),
      v.object({
        provider: databaseProvider,
        host: v.string(),
        database: v.string(),
        encrypted: v.string(),
      }),
    ),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const project = await ctx.db.get("projects", args.projectId);
    if (!project || project.ownerId !== args.ownerId) {
      throw new ConvexError("Project not found");
    }
    const row = await findDatabase(ctx, args.projectId);
    const { connection } = args;
    if (!connection) {
      if (row) await ctx.db.delete("projectDatabases", row._id);
      return;
    }
    if (
      connection.host.length > MAX_TEXT ||
      connection.database.length > MAX_TEXT ||
      connection.encrypted.length > MAX_PAYLOAD
    ) {
      throw new ConvexError("The connection string is too long");
    }
    const now = Date.now();
    const fields = { ...connection, connectedAt: now, changedAt: now };
    if (row) await ctx.db.patch("projectDatabases", row._id, fields);
    else {
      await ctx.db.insert("projectDatabases", {
        projectId: args.projectId,
        ...fields,
      });
    }
  },
});

/** Has open Database panels look again, after the agent changed something. */
export const markChanged = mutation({
  args: { internalKey: v.string(), projectId: v.id("projects") },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const row = await findDatabase(ctx, args.projectId);
    if (row) {
      await ctx.db.patch("projectDatabases", row._id, {
        changedAt: Date.now(),
      });
    }
  },
});
