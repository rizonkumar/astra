import "server-only";

import { convex } from "@/lib/convex-server";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  MCP_CONNECT_ACTIVITY,
  MCP_PAUSE_AFTER_FAILED_RUNS,
} from "../../../../convex/lib/mcp";
import {
  buildMcpRunTools,
  clip,
  formatMcpResult,
  mcpToolBudget,
  summarizeArgs,
  type McpRunTool,
} from "../lib/toolset";
import {
  MCP_CALL_TIMEOUT_MS,
  decryptHeaders,
  describeMcpError,
  listAllTools,
  withMcpClient,
} from "./client";

/** Who and where an agent run is. */
export interface McpRunContext {
  internalKey: string;
  userId: string;
  projectId: Id<"projects">;
  conversationId: Id<"conversations">;
  messageId: Id<"messages">;
  runId: string;
}

/** The header values a server's requests carry, to keep out of error text. */
const headerSecrets = (server: { encryptedHeaders?: string }) => {
  try {
    return Object.values(decryptHeaders(server.encryptedHeaders));
  } catch {
    return [];
  }
};

/** What the model reads back from one call. */
const MAX_OUTPUT_CHARS = 20_000;
/** What the work log keeps of a result. */
const MAX_LOG_RESULT_CHARS = 2_000;
/** Everything a run waits for while listing tools, across servers. */
const LOAD_TIMEOUT_MS = 15_000;

export { MCP_CONNECT_ACTIVITY };

/** Args shown on the approval card; the full call still runs unclipped. */
const MAX_APPROVAL_ARGS_CHARS = 8_000;

/**
 * Rejects with "timed out" after `ms` and aborts `controller` (which closes
 * the MCP client); the timer is cleared as soon as `promise` settles.
 */
const timeout = async <T>(
  promise: Promise<T>,
  ms: number,
  controller: AbortController,
): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new Error("timed out"));
        }, ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
};

const logActivity = (
  ctx: McpRunContext,
  activity: {
    tool: string;
    summary: string;
    status: "ok" | "error";
    mcp: {
      server: string;
      preset?: string;
      tool: string;
      args: string;
      result: string;
    };
  },
) =>
  convex.mutation(api.system.appendToolActivity, {
    internalKey: ctx.internalKey,
    messageId: ctx.messageId,
    runId: ctx.runId,
    activity,
  });

/**
 * Connects to each MCP server this run may use, lists its tools (saving the
 * list for Settings), and returns the tools the model gets: prefixed names,
 * the user's tool switches applied, read-only tools only outside Agent mode,
 * capped so the whole toolset stays within `MAX_AGENT_TOOLS`. Local models
 * only get servers allowed with them. A server that can't be reached is
 * skipped quietly: a muted work-log row, never a failed run; after
 * `MCP_PAUSE_AFTER_FAILED_RUNS` runs in a row it is paused.
 */
export const loadMcpTools = async (
  ctx: McpRunContext,
  options: {
    readOnlyOnly: boolean;
    builtInNames: string[];
    localModel: boolean;
  },
): Promise<McpRunTool[]> => {
  const servers = await convex.query(api.mcp.forRun, {
    internalKey: ctx.internalKey,
    ownerId: ctx.userId,
    projectId: ctx.projectId,
    conversationId: ctx.conversationId,
    localModel: options.localModel,
  });
  if (servers.length === 0) return [];

  const listed = await Promise.all(
    servers.map(async (server) => {
      // Bookkeeping failures (Convex hiccups) never take other servers down.
      const controller = new AbortController();
      let tools: Awaited<ReturnType<typeof listAllTools>>;
      try {
        tools = await timeout(
          withMcpClient(server, listAllTools, controller.signal),
          LOAD_TIMEOUT_MS,
          controller,
        );
      } catch (error) {
        const reason = describeMcpError(error, headerSecrets(server));
        const { paused } = await convex
          .mutation(api.mcp.recordCheckForServer, {
            internalKey: ctx.internalKey,
            serverId: server._id,
            error: reason,
            fromRun: true,
          })
          .catch(() => ({ paused: false }));
        await logActivity(ctx, {
          tool: MCP_CONNECT_ACTIVITY,
          summary: `Skipped MCP server ${server.name}: not reachable`,
          status: "ok",
          mcp: {
            server: server.name,
            preset: server.preset,
            tool: "connect",
            args: "",
            result: paused
              ? `${reason}\n\nPaused after ${MCP_PAUSE_AFTER_FAILED_RUNS} runs in a row that couldn't reach it. Retry it in Settings → MCP servers.`
              : reason,
          },
        }).catch(() => undefined);
        return null;
      }
      await convex
        .mutation(api.mcp.recordCheckForServer, {
          internalKey: ctx.internalKey,
          serverId: server._id,
          tools: tools.map((tool) => ({
            name: tool.name,
            description: tool.description,
            readOnly: tool.annotations?.readOnlyHint === true,
          })),
        })
        .catch((error: unknown) =>
          console.warn("[mcp] couldn't save the tool list", error),
        );
      return { server, tools };
    }),
  );

  const { tools, dropped } = buildMcpRunTools(
    listed
      .filter((entry) => entry !== null)
      .map(({ server, tools }) => ({
        server: {
          serverId: server._id,
          name: server.name,
          preset: server.preset,
          askBeforeRunning: server.askBeforeRunning,
          disabledTools: server.disabledTools,
        },
        tools,
      })),
    {
      budget: mcpToolBudget(options.builtInNames.length),
      readOnlyOnly: options.readOnlyOnly,
      reserved: options.builtInNames,
    },
  );
  if (dropped > 0) {
    console.warn(`[mcp] left out ${dropped} tools over the tool cap`);
  }
  return tools;
};

/**
 * Shows the approval card for a call. Returns false when the run is no
 * longer running (nothing to wait for).
 */
export const requestMcpApproval = (
  ctx: McpRunContext,
  tool: McpRunTool,
  input: unknown,
) =>
  convex.mutation(api.mcp.requestApproval, {
    internalKey: ctx.internalKey,
    messageId: ctx.messageId,
    runId: ctx.runId,
    server: tool.serverName,
    preset: tool.preset,
    tool: tool.tool,
    args: clip(
      JSON.stringify(input ?? {}, null, 2) ?? "{}",
      MAX_APPROVAL_ARGS_CHARS,
    ),
  });

/** Logs a call the user denied (or didn't answer) and tells the model. */
export const recordMcpDenied = async (
  ctx: McpRunContext,
  tool: McpRunTool,
  input: unknown,
  reason: "denied" | "timeout",
) => {
  await logActivity(ctx, {
    tool: tool.name,
    summary: `Skipped ${tool.tool}`,
    status: "ok",
    mcp: {
      server: tool.serverName,
      preset: tool.preset,
      tool: tool.tool,
      args: summarizeArgs(input),
      result:
        reason === "denied" ? "You denied this call." : "No answer in time.",
    },
  });
  return reason === "denied"
    ? `Error: the user denied running ${tool.name}. Don't retry it; continue without it or ask what they'd like instead.`
    : `Error: the user didn't approve ${tool.name} in time. Continue without it.`;
};

/**
 * Calls one MCP tool and logs it. Never throws: a failure (the server is
 * down, the tool reports an error, a timeout) goes back to the model as a
 * tool error so the run carries on.
 */
/** The tool's arguments as an object: none given is empty, anything else is invalid (null). */
const toArgs = (input: unknown): Record<string, unknown> | null => {
  if (input && typeof input === "object" && !Array.isArray(input)) {
    return input as Record<string, unknown>;
  }
  return input === undefined || input === null ? {} : null;
};

export const callMcpTool = async (
  ctx: McpRunContext,
  tool: McpRunTool,
  input: unknown,
): Promise<string> => {
  // Stopped since the model asked: a call can change things for real.
  const running = await convex.mutation(api.system.updateMessage, {
    internalKey: ctx.internalKey,
    messageId: ctx.messageId,
    runId: ctx.runId,
  });
  if (!running) return "Error: the run was stopped.";
  const args = toArgs(input);
  let text: string;
  let failed: boolean;
  if (!args) {
    text = `Error: invalid input for ${tool.name}. Send the arguments as a JSON object.`;
    failed = true;
  } else {
    let secrets: string[] = [];
    try {
      const server = await convex.query(api.mcp.getForServer, {
        internalKey: ctx.internalKey,
        ownerId: ctx.userId,
        serverId: tool.serverId as Id<"mcpServers">,
      });
      if (!server || !server.enabled) {
        throw new Error(
          `The ${tool.serverName} MCP server is no longer connected.`,
        );
      }
      secrets = headerSecrets(server);
      const result = await withMcpClient(server, (client) =>
        client.callTool({
          name: tool.tool,
          arguments: args,
          options: { timeout: MCP_CALL_TIMEOUT_MS },
        }),
      );
      const formatted = formatMcpResult(result);
      failed = formatted.isError;
      text = formatted.isError ? `Error: ${formatted.text}` : formatted.text;
    } catch (error) {
      failed = true;
      text = `Error: ${describeMcpError(error, secrets)}`;
    }
  }

  await logActivity(ctx, {
    tool: tool.name,
    summary: `Called ${tool.tool}`,
    status: failed ? "error" : "ok",
    mcp: {
      server: tool.serverName,
      preset: tool.preset,
      tool: tool.tool,
      args: summarizeArgs(input),
      result: clip(text, MAX_LOG_RESULT_CHARS),
    },
  }).catch((error: unknown) =>
    console.warn("[mcp] couldn't log a tool call", error),
  );
  return clip(text, MAX_OUTPUT_CHARS);
};
