/**
 * MCP servers a user connected (Settings → MCP servers) and the per-thread
 * switches in the composer. Header values are encrypted on the Next.js
 * server (`src/app/api/settings/mcp`), so creating a server or changing its
 * URL or headers goes through the internal-key functions here; toggles go
 * straight from the browser.
 */
import { ConvexError, v } from "convex/values";

import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import {
  validateInternalKey,
  verifyAuth,
  getProjectRole,
  verifyProjectAccess,
} from "./lib/guards";
import { notifyThread } from "./lib/push";
import {
  MAX_APPROVAL_ARGS,
  MAX_MCP_HEADERS,
  MAX_MCP_NAME,
  MAX_MCP_SERVERS,
  MAX_MCP_URL,
  MCP_APPROVE,
  MCP_DENY,
  MCP_PAUSE_AFTER_FAILED_RUNS,
  slugifyMcpName,
} from "./lib/mcp";
import { cutText } from "./lib/text";
import { mcpToolInfo, mcpTransport } from "./schema";

const MAX_ENCRYPTED_HEADERS = 16_384;
const MAX_TOOLS_KEPT = 200;
const MAX_TOOL_DESCRIPTION = 1000;
const MAX_ERROR = 500;
const MAX_SCOPED_PROJECTS = 100;

const headerHint = v.object({ name: v.string(), hint: v.string() });

const listOwned = (ctx: QueryCtx, ownerId: string) =>
  ctx.db
    .query("mcpServers")
    .withIndex("by_owner", (q) => q.eq("ownerId", ownerId))
    .take(MAX_MCP_SERVERS + 1);

const getOwned = async (
  ctx: QueryCtx,
  ownerId: string,
  serverId: Id<"mcpServers">,
) => {
  const server = await ctx.db.get(serverId);
  if (!server || server.ownerId !== ownerId) {
    throw new ConvexError("MCP server not found");
  }
  return server;
};

/** The server as Settings sees it: no encrypted headers. */
const toPublic = (server: Doc<"mcpServers">) => ({
  _id: server._id,
  name: server.name,
  url: server.url,
  transport: server.transport,
  preset: server.preset ?? null,
  headerHints: server.headerHints,
  enabled: server.enabled,
  scope: server.scope,
  projectIds: server.projectIds,
  askBeforeRunning: server.askBeforeRunning,
  disabledTools: server.disabledTools,
  tools: server.tools ?? null,
  lastCheckedAt: server.lastCheckedAt ?? null,
  lastError: server.lastError ?? null,
  failedRuns: server.failedRuns ?? 0,
  paused: server.pausedAt !== undefined,
  useWithLocalModels: server.useWithLocalModels === true,
  createdAt: server.createdAt,
});

export type PublicMcpServer = ReturnType<typeof toPublic>;

const appliesTo = (server: Doc<"mcpServers">, projectId: Id<"projects">) =>
  server.scope === "all" || server.projectIds.includes(projectId);

const checkName = async (
  ctx: QueryCtx,
  ownerId: string,
  name: string,
  exceptId?: Id<"mcpServers">,
) => {
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > MAX_MCP_NAME) {
    throw new ConvexError(`Name must be 1–${MAX_MCP_NAME} characters`);
  }
  // Tool names are prefixed with the slug, so slugs must differ too.
  const slug = slugifyMcpName(trimmed);
  const clash = (await listOwned(ctx, ownerId)).find(
    (server) => server._id !== exceptId && slugifyMcpName(server.name) === slug,
  );
  if (clash) {
    throw new ConvexError(`You already have a server named "${clash.name}"`);
  }
  return trimmed;
};

const checkSecrets = (
  encryptedHeaders: string | null | undefined,
  hints: { name: string; hint: string }[] | undefined,
) => {
  if (encryptedHeaders && encryptedHeaders.length > MAX_ENCRYPTED_HEADERS) {
    throw new ConvexError("Headers are too large");
  }
  if (hints && hints.length > MAX_MCP_HEADERS) {
    throw new ConvexError(`At most ${MAX_MCP_HEADERS} headers`);
  }
};

export const checkProjects = async (
  ctx: QueryCtx,
  ownerId: string,
  projectIds: Id<"projects">[],
  saved: Id<"projects">[] = [],
): Promise<Id<"projects">[]> => {
  if (projectIds.length > MAX_SCOPED_PROJECTS) {
    throw new ConvexError("Too many projects");
  }
  const found: Id<"projects">[] = [];
  for (const projectId of new Set(projectIds)) {
    const project = await ctx.db.get(projectId);
    if (project && (await getProjectRole(ctx, project, ownerId))) {
      found.push(projectId);
    } else if (project && !saved.includes(projectId)) {
      throw new ConvexError("Project not found");
    }
    // Projects deleted or left since the server was saved are dropped: the
    // user can't untick what no longer shows.
  }
  return found;
};

/* ─────────────────────────────── Settings ─────────────────────────────── */

/** The signed-in user's servers, oldest first. Never includes header values. */
export const list = query({
  args: {},
  handler: async (ctx) => {
    const identity = await verifyAuth(ctx);
    const servers = await listOwned(ctx, identity.subject);
    return servers.sort((a, b) => a.createdAt - b.createdAt).map(toPublic);
  },
});

export const setEnabled = mutation({
  args: { serverId: v.id("mcpServers"), enabled: v.boolean() },
  handler: async (ctx, args) => {
    const identity = await verifyAuth(ctx);
    const server = await getOwned(ctx, identity.subject, args.serverId);
    await ctx.db.patch(server._id, {
      enabled: args.enabled,
      // Switching it back on gives a paused server another try.
      ...(args.enabled && { failedRuns: undefined, pausedAt: undefined }),
      updatedAt: Date.now(),
    });
  },
});

/** Whether local (Ollama) models get this server's tools too. */
export const setUseWithLocalModels = mutation({
  args: { serverId: v.id("mcpServers"), use: v.boolean() },
  handler: async (ctx, args) => {
    const identity = await verifyAuth(ctx);
    const server = await getOwned(ctx, identity.subject, args.serverId);
    await ctx.db.patch(server._id, {
      useWithLocalModels: args.use,
      updatedAt: Date.now(),
    });
  },
});

export const setAskBeforeRunning = mutation({
  args: { serverId: v.id("mcpServers"), ask: v.boolean() },
  handler: async (ctx, args) => {
    const identity = await verifyAuth(ctx);
    const server = await getOwned(ctx, identity.subject, args.serverId);
    await ctx.db.patch(server._id, {
      askBeforeRunning: args.ask,
      updatedAt: Date.now(),
    });
  },
});

/** Turns one of the server's tools on or off. */
export const setToolEnabled = mutation({
  args: {
    serverId: v.id("mcpServers"),
    tool: v.string(),
    enabled: v.boolean(),
  },
  handler: async (ctx, args) => {
    const identity = await verifyAuth(ctx);
    const server = await getOwned(ctx, identity.subject, args.serverId);
    const others = server.disabledTools.filter((name) => name !== args.tool);
    await ctx.db.patch(server._id, {
      disabledTools: args.enabled
        ? others
        : [...others, args.tool].slice(-MAX_TOOLS_KEPT),
      updatedAt: Date.now(),
    });
  },
});

export const setScope = mutation({
  args: {
    serverId: v.id("mcpServers"),
    scope: v.union(v.literal("all"), v.literal("projects")),
    projectIds: v.array(v.id("projects")),
  },
  handler: async (ctx, args) => {
    const identity = await verifyAuth(ctx);
    const server = await getOwned(ctx, identity.subject, args.serverId);
    await ctx.db.patch(server._id, {
      scope: args.scope,
      projectIds: await checkProjects(
        ctx,
        identity.subject,
        args.projectIds,
        server.projectIds,
      ),
      updatedAt: Date.now(),
    });
  },
});

export const remove = mutation({
  args: { serverId: v.id("mcpServers") },
  handler: async (ctx, args) => {
    const identity = await verifyAuth(ctx);
    const server = await getOwned(ctx, identity.subject, args.serverId);
    await ctx.db.delete(server._id);
  },
});

/* ─────────────────────────────── Composer ─────────────────────────────── */

/**
 * The enabled servers that apply to a project, each with whether this thread
 * turned it off. Tool counts come from the last successful connection.
 */
export const forThread = query({
  args: {
    projectId: v.id("projects"),
    conversationId: v.optional(v.id("conversations")),
  },
  handler: async (ctx, args) => {
    const { userId } = await verifyProjectAccess(ctx, args.projectId, "edit");
    const conversation = args.conversationId
      ? await ctx.db.get(args.conversationId)
      : null;
    const off =
      conversation && conversation.projectId === args.projectId
        ? (conversation.mcpOff ?? [])
        : [];
    const servers = await listOwned(ctx, userId);
    return servers
      .filter((server) => server.enabled && appliesTo(server, args.projectId))
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((server) => ({
        _id: server._id,
        name: server.name,
        preset: server.preset ?? null,
        toolCount: (server.tools ?? []).filter(
          (tool) => !server.disabledTools.includes(tool.name),
        ).length,
        lastError: server.lastError ?? null,
        paused: server.pausedAt !== undefined,
        useWithLocalModels: server.useWithLocalModels === true,
        on: !off.includes(server._id),
      }));
  },
});

/** Turns a server on or off for one thread. */
export const setThreadServer = mutation({
  args: {
    conversationId: v.id("conversations"),
    serverId: v.id("mcpServers"),
    on: v.boolean(),
  },
  handler: async (ctx, args) => {
    const conversation = await ctx.db.get(args.conversationId);
    if (!conversation) throw new ConvexError("Thread not found");
    const { userId } = await verifyProjectAccess(
      ctx,
      conversation.projectId,
      "edit",
    );
    await getOwned(ctx, userId, args.serverId);
    const others = (conversation.mcpOff ?? []).filter(
      (id) => id !== args.serverId,
    );
    await ctx.db.patch(conversation._id, {
      mcpOff: args.on ? others : [...others, args.serverId],
    });
  },
});

/* ──────────────────────────── Trusted server ──────────────────────────── */

const serverFields = {
  name: v.string(),
  url: v.string(),
  transport: mcpTransport,
  preset: v.optional(v.string()),
};

const checkUrl = (url: string) => {
  if (url.length > MAX_MCP_URL) throw new ConvexError("URL is too long");
  return url;
};

export const createForServer = mutation({
  args: {
    internalKey: v.string(),
    ownerId: v.string(),
    ...serverFields,
    encryptedHeaders: v.optional(v.string()),
    headerHints: v.array(headerHint),
    scope: v.union(v.literal("all"), v.literal("projects")),
    projectIds: v.array(v.id("projects")),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const existing = await listOwned(ctx, args.ownerId);
    if (existing.length >= MAX_MCP_SERVERS) {
      throw new ConvexError(`You can connect up to ${MAX_MCP_SERVERS} servers`);
    }
    checkSecrets(args.encryptedHeaders, args.headerHints);
    const now = Date.now();
    return await ctx.db.insert("mcpServers", {
      ownerId: args.ownerId,
      name: await checkName(ctx, args.ownerId, args.name),
      url: checkUrl(args.url),
      transport: args.transport,
      preset: args.preset,
      encryptedHeaders: args.encryptedHeaders,
      headerHints: args.headerHints,
      enabled: true,
      scope: args.scope,
      projectIds: await checkProjects(ctx, args.ownerId, args.projectIds),
      askBeforeRunning: true,
      disabledTools: [],
      createdAt: now,
      updatedAt: now,
    });
  },
});

/**
 * Edits name, URL, transport and scope; headers too when `encryptedHeaders`
 * is passed (null clears them, undefined keeps them). A new URL forgets the
 * old tool list; it and new headers also give a paused server another try.
 */
export const updateForServer = mutation({
  args: {
    internalKey: v.string(),
    ownerId: v.string(),
    serverId: v.id("mcpServers"),
    ...serverFields,
    encryptedHeaders: v.optional(v.union(v.string(), v.null())),
    headerHints: v.optional(v.array(headerHint)),
    scope: v.union(v.literal("all"), v.literal("projects")),
    projectIds: v.array(v.id("projects")),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const server = await getOwned(ctx, args.ownerId, args.serverId);
    checkSecrets(args.encryptedHeaders, args.headerHints);
    const moved =
      server.url !== args.url || server.transport !== args.transport;
    await ctx.db.patch(server._id, {
      name: await checkName(ctx, args.ownerId, args.name, server._id),
      url: checkUrl(args.url),
      transport: args.transport,
      ...(args.encryptedHeaders !== undefined && {
        encryptedHeaders: args.encryptedHeaders ?? undefined,
        headerHints: args.headerHints ?? [],
      }),
      scope: args.scope,
      projectIds: await checkProjects(
        ctx,
        args.ownerId,
        args.projectIds,
        server.projectIds,
      ),
      ...(moved && { tools: undefined }),
      // It failed with the old way to connect: runs try the new one.
      ...((moved || args.encryptedHeaders !== undefined) && {
        lastCheckedAt: undefined,
        lastError: undefined,
        failedRuns: undefined,
        pausedAt: undefined,
      }),
      updatedAt: Date.now(),
    });
  },
});

/** One server with its encrypted headers, for a connection test. */
export const getForServer = query({
  args: {
    internalKey: v.string(),
    ownerId: v.string(),
    serverId: v.id("mcpServers"),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const server = await ctx.db.get(args.serverId);
    return server && server.ownerId === args.ownerId ? server : null;
  },
});

/**
 * Saves what a connection found: the tool list, or why it failed. A success
 * resets the failed-run count and un-pauses the server. A failure during an
 * agent run (`fromRun`) counts toward pausing it; a test from Settings
 * doesn't. Returns whether the server is now paused.
 */
export const recordCheckForServer = mutation({
  args: {
    internalKey: v.string(),
    serverId: v.id("mcpServers"),
    tools: v.optional(v.array(mcpToolInfo)),
    error: v.optional(v.string()),
    fromRun: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const server = await ctx.db.get(args.serverId);
    if (!server) return { paused: false };
    const now = Date.now();
    if (args.tools) {
      await ctx.db.patch(server._id, {
        lastCheckedAt: now,
        tools: args.tools.slice(0, MAX_TOOLS_KEPT).map((tool) => ({
          ...tool,
          description:
            tool.description &&
            cutText(tool.description, 0, MAX_TOOL_DESCRIPTION),
        })),
        lastError: undefined,
        failedRuns: undefined,
        pausedAt: undefined,
      });
      return { paused: false };
    }
    const failedRuns = (server.failedRuns ?? 0) + (args.fromRun ? 1 : 0);
    const pausedAt =
      server.pausedAt ??
      (failedRuns >= MCP_PAUSE_AFTER_FAILED_RUNS ? now : undefined);
    await ctx.db.patch(server._id, {
      lastCheckedAt: now,
      lastError: cutText(args.error ?? "Connection failed", 0, MAX_ERROR),
      failedRuns,
      pausedAt,
    });
    return { paused: pausedAt !== undefined };
  },
});

/**
 * The servers an agent run in this thread may use: enabled, not paused,
 * scoped to the project, not turned off for the thread and, for a local
 * model, allowed with local models. Includes encrypted headers.
 */
export const forRun = query({
  args: {
    internalKey: v.string(),
    ownerId: v.string(),
    projectId: v.id("projects"),
    conversationId: v.id("conversations"),
    localModel: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const conversation = await ctx.db.get(args.conversationId);
    const off = conversation?.mcpOff ?? [];
    const servers = await listOwned(ctx, args.ownerId);
    return servers
      .filter(
        (server) =>
          server.enabled &&
          server.pausedAt === undefined &&
          (!args.localModel || server.useWithLocalModels === true) &&
          appliesTo(server, args.projectId) &&
          !off.includes(server._id),
      )
      .sort((a, b) => a.createdAt - b.createdAt);
  },
});

/**
 * Asks the user to approve an MCP tool call or, with `kind: "command"`, a
 * shell command (`args` is the command): the questions card shows it
 * with Approve and Deny, and the answer comes back through the same route
 * and event as askUser answers.
 */
export const requestApproval = mutation({
  args: {
    internalKey: v.string(),
    messageId: v.id("messages"),
    runId: v.string(),
    kind: v.optional(v.union(v.literal("command"), v.literal("database"))),
    server: v.string(),
    preset: v.optional(v.string()),
    tool: v.string(),
    args: v.string(),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    const message = await ctx.db.get(args.messageId);
    if (message?.status !== "processing" || message.runId !== args.runId) {
      return false;
    }
    await ctx.db.patch(message._id, {
      questions: {
        items: [
          {
            question:
              args.kind === "command"
                ? "Run this command?"
                : args.kind === "database"
                  ? `Change the database: ${args.tool}?`
                  : `Run ${args.tool} on ${args.server}?`,
            options: [MCP_APPROVE, MCP_DENY],
          },
        ],
        approval: {
          kind: args.kind,
          server: args.server,
          preset: args.preset,
          tool: args.tool,
          args: cutText(args.args, 0, MAX_APPROVAL_ARGS),
        },
      },
      lastActivityAt: Date.now(),
    });
    await ctx.db.patch(message.conversationId, {
      awaitingAnswer: true,
      updatedAt: Date.now(),
    });
    await notifyThread(ctx, message, "waiting");
    return true;
  },
});
