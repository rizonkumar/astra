import { jsonSchema, tool, type ToolSet } from "ai";

import {
  MAX_AGENT_TOOLS,
  MAX_MCP_TOOLS,
  mcpToolName,
} from "../../../../convex/lib/mcp";
import { cutText } from "../../../../convex/lib/text";

/** A tool as an MCP server lists it (`tools/list`). */
export interface ListedMcpTool {
  name: string;
  description?: string;
  inputSchema?: unknown;
  annotations?: { readOnlyHint?: boolean };
}

/** What a run needs to know about a server, without its secrets. */
export interface McpServerForRun {
  serverId: string;
  name: string;
  preset?: string;
  askBeforeRunning: boolean;
  disabledTools: string[];
}

/**
 * One MCP tool in a run. Plain JSON, so it can cross Inngest step
 * boundaries; `toMcpToolSet` turns the list into model-facing tools.
 */
export interface McpRunTool {
  /** `mcp_<server>_<tool>`: what the model calls. */
  name: string;
  /** The server's own name for it. */
  tool: string;
  serverId: string;
  serverName: string;
  preset?: string;
  description: string;
  inputSchema: Record<string, unknown>;
  readOnly: boolean;
  /** Ask the user before each call. */
  needsApproval: boolean;
}

const MAX_DESCRIPTION = 1024;

/** A JSON schema the providers accept: an object schema, never undefined. */
export const toObjectSchema = (schema: unknown): Record<string, unknown> => {
  if (
    schema &&
    typeof schema === "object" &&
    !Array.isArray(schema) &&
    (schema as { type?: unknown }).type === "object"
  ) {
    const { properties, ...rest } = schema as Record<string, unknown>;
    return { ...rest, properties: properties ?? {} };
  }
  return { type: "object", properties: {} };
};

/**
 * The MCP tools a run gets: each server's tools minus the ones the user
 * turned off, named `mcp_<server>_<tool>`, in server order, up to `budget`.
 * Read-only mode (Ask, Plan) keeps only tools the server marks read-only.
 */
export const buildMcpRunTools = (
  servers: { server: McpServerForRun; tools: ListedMcpTool[] }[],
  options: { budget: number; readOnlyOnly?: boolean; reserved?: string[] },
): { tools: McpRunTool[]; dropped: number } => {
  const taken = new Set(options.reserved ?? []);
  const tools: McpRunTool[] = [];
  let dropped = 0;
  for (const { server, tools: listed } of servers) {
    for (const entry of listed) {
      if (server.disabledTools.includes(entry.name)) continue;
      const readOnly = entry.annotations?.readOnlyHint === true;
      if (options.readOnlyOnly && !readOnly) continue;
      const name = mcpToolName(server.name, entry.name);
      if (taken.has(name)) continue;
      if (tools.length >= options.budget) {
        dropped += 1;
        continue;
      }
      taken.add(name);
      tools.push({
        name,
        tool: entry.name,
        serverId: server.serverId,
        serverName: server.name,
        preset: server.preset,
        description: (
          entry.description?.trim() || `${entry.name} from ${server.name}`
        ).slice(0, MAX_DESCRIPTION),
        inputSchema: toObjectSchema(entry.inputSchema),
        readOnly,
        needsApproval: server.askBeforeRunning && !readOnly,
      });
    }
  }
  return { tools, dropped };
};

/** How many MCP tools fit next to `builtInCount` built-in tools. */
export const mcpToolBudget = (builtInCount: number) =>
  Math.max(0, Math.min(MAX_MCP_TOOLS, MAX_AGENT_TOOLS - builtInCount));

/** Model-facing definitions. No `execute`: the agent loop runs each call in its own step. */
export const toMcpToolSet = (tools: McpRunTool[]): ToolSet =>
  Object.fromEntries(
    tools.map((entry) => [
      entry.name,
      tool({
        description: entry.description,
        inputSchema: jsonSchema(entry.inputSchema),
      }),
    ]),
  );

const MAX_ARG_SUMMARY = 80;

/** `owner: "acme", title: "Fix login"` for the work log, cut to one short line. */
export const summarizeArgs = (input: unknown) => {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return input === undefined
      ? ""
      : cutText(JSON.stringify(input), 0, MAX_ARG_SUMMARY);
  }
  const text = Object.entries(input as Record<string, unknown>)
    .map(([key, value]) => {
      const shown =
        typeof value === "string"
          ? JSON.stringify(
              value.length > 40 ? `${cutText(value, 0, 40)}…` : value,
            )
          : JSON.stringify(value);
      return `${key}: ${shown ?? "null"}`;
    })
    .join(", ");
  return text.length > MAX_ARG_SUMMARY
    ? `${cutText(text, 0, MAX_ARG_SUMMARY - 1)}…`
    : text;
};

/** A tool result's content, as MCP returns it. */
interface McpContentPart {
  type: string;
  text?: string;
  mimeType?: string;
  uri?: string;
  resource?: { uri?: string; text?: string; mimeType?: string };
  name?: string;
}

/** Text the model reads for a `tools/call` result; images and blobs become placeholders. */
export const formatMcpResult = (result: {
  content?: unknown;
  structuredContent?: unknown;
  isError?: boolean;
  toolResult?: unknown;
}) => {
  const parts = Array.isArray(result.content)
    ? (result.content as McpContentPart[])
    : [];
  const text = parts
    .map((part) => {
      switch (part.type) {
        case "text":
          return part.text ?? "";
        case "image":
          return `[image${part.mimeType ? ` ${part.mimeType}` : ""}]`;
        case "audio":
          return `[audio${part.mimeType ? ` ${part.mimeType}` : ""}]`;
        case "resource":
          return (
            part.resource?.text ?? `[resource ${part.resource?.uri ?? ""}]`
          );
        case "resource_link":
          return `[link ${part.name ?? ""} ${part.uri ?? ""}]`.replace(
            /\s+]/,
            "]",
          );
        default:
          return `[${part.type}]`;
      }
    })
    .filter(Boolean)
    .join("\n");
  const body =
    text ||
    (result.structuredContent !== undefined
      ? JSON.stringify(result.structuredContent, null, 2)
      : result.toolResult !== undefined
        ? JSON.stringify(result.toolResult, null, 2)
        : "(no output)");
  return { text: body, isError: result.isError === true };
};

/** Cuts text to `max` characters with a note saying how much was dropped. */
export const clip = (text: string, max: number) =>
  text.length > max
    ? `${cutText(text, 0, max)}\n… [truncated ${text.length - max} characters]`
    : text;
