import "server-only";

import { createMCPClient, type MCPClient } from "@ai-sdk/mcp";

import { resolvesToPrivate } from "@/lib/ai/ollama";
import { decryptSecret } from "@/lib/crypto";

import type { ListedMcpTool } from "../lib/toolset";

/** Connecting and the protocol handshake. */
export const MCP_CONNECT_TIMEOUT_MS = 10_000;
/** Listing a server's tools. */
export const MCP_LIST_TIMEOUT_MS = 10_000;
/** One tool call. */
export const MCP_CALL_TIMEOUT_MS = 60_000;
/** Pages of `tools/list` read before giving up on the rest. */
const MAX_LIST_PAGES = 5;

/** A failure whose message is safe and useful to show the user. */
export class McpConnectionError extends Error {}

const isProduction = () => process.env.NODE_ENV === "production";

/**
 * Whether Flint may connect to `rawUrl`. In production only https URLs whose
 * host is public (and resolves to public addresses) are allowed, so a hosted
 * Flint can't be used to reach its own network; in local dev, http and
 * localhost work too. Checked right before each connection.
 */
export const checkMcpUrl = async (
  rawUrl: string,
): Promise<{ ok: true; url: URL } | { ok: false; reason: string }> => {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return { ok: false, reason: "That isn't a valid URL." };
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    return { ok: false, reason: "The URL must start with https://." };
  }
  if (url.username || url.password) {
    return {
      ok: false,
      reason: "Put credentials in a header, not in the URL.",
    };
  }
  if (!isProduction()) return { ok: true, url };
  if (url.protocol !== "https:") {
    return { ok: false, reason: "The URL must start with https://." };
  }
  if (await resolvesToPrivate(url.hostname)) {
    return {
      ok: false,
      reason:
        "Private and local addresses are only allowed when Flint runs locally.",
    };
  }
  return { ok: true, url };
};

/**
 * Fetch for every MCP request: never follows redirects, and in production
 * checks each request's host again, since an SSE server names its own
 * message endpoint and DNS can change between requests.
 */
const mcpFetch: typeof fetch = async (input, init) => {
  const target =
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.href
        : input.url;
  const check = await checkMcpUrl(target);
  if (!check.ok) throw new McpConnectionError(check.reason);
  return fetch(input, { ...init, redirect: "error" });
};

/** The stored headers, decrypted. */
export const decryptHeaders = (encrypted?: string): Record<string, string> => {
  if (!encrypted) return {};
  try {
    const parsed = JSON.parse(decryptSecret(encrypted)) as unknown;
    if (!parsed || typeof parsed !== "object") return {};
    return Object.fromEntries(
      Object.entries(parsed as Record<string, unknown>).filter(
        (entry): entry is [string, string] => typeof entry[1] === "string",
      ),
    );
  } catch {
    throw new McpConnectionError(
      "The saved headers can't be read anymore. Edit the server and enter them again.",
    );
  }
};

export interface McpConnectionConfig {
  url: string;
  transport: "http" | "sse";
  encryptedHeaders?: string;
}

/** Plain words for a failed connection or call. */
export const describeMcpError = (error: unknown): string => {
  if (error instanceof McpConnectionError) return error.message;
  const message = error instanceof Error ? error.message : String(error);
  const cause =
    error instanceof Error && error.cause instanceof Error
      ? error.cause.message
      : "";
  const all = `${message} ${cause}`;
  const status = /\b(?:HTTP |status:? ?|\()([1-5]\d\d)\b/i.exec(all)?.[1];
  if (status === "401" || status === "403") {
    return `The server refused the request (${status}). Check the token or headers.`;
  }
  if (status === "404") {
    return "Nothing answered at this URL (404). Check the path, often /mcp or /sse.";
  }
  if (status === "405" || status === "406") {
    return `The server didn't accept this transport (${status}). Try switching between Streamable HTTP and SSE.`;
  }
  if (status && status.startsWith("5")) {
    return `The server had an error (${status}). Try again later.`;
  }
  if (/redirect/i.test(all)) {
    return "The server answered with a redirect, which Flint doesn't follow. Use the final URL.";
  }
  if (/timeout|timed out|aborted/i.test(all)) {
    return "The server didn't answer in time.";
  }
  if (/ECONNREFUSED|ENOTFOUND|EAI_AGAIN|fetch failed|getaddrinfo/i.test(all)) {
    return "Couldn't reach the server. Check the URL and that it's running.";
  }
  return message.slice(0, 300) || "The connection failed.";
};

/** Opens a client; close it with `client.close()` when done. */
export const connectMcp = async (
  config: McpConnectionConfig,
): Promise<MCPClient> => {
  const check = await checkMcpUrl(config.url);
  if (!check.ok) throw new McpConnectionError(check.reason);
  const headers = decryptHeaders(config.encryptedHeaders);
  try {
    return (await createMCPClient({
      transport: {
        type: config.transport,
        url: check.url.href,
        headers,
        fetch: mcpFetch,
        redirect: "error",
      },
      clientName: "flint",
      initializationOptions: { timeout: MCP_CONNECT_TIMEOUT_MS },
      onUncaughtError: () => {},
    })) as MCPClient;
  } catch (error) {
    throw new McpConnectionError(describeMcpError(error));
  }
};

/** Runs `work` with a connected client and always closes it. */
export const withMcpClient = async <T>(
  config: McpConnectionConfig,
  work: (client: MCPClient) => Promise<T>,
): Promise<T> => {
  const client = await connectMcp(config);
  try {
    return await work(client);
  } finally {
    await client.close().catch(() => {});
  }
};

/** Every tool the server lists, following pagination a few pages. */
export const listAllTools = async (
  client: MCPClient,
): Promise<ListedMcpTool[]> => {
  const tools: ListedMcpTool[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_LIST_PAGES; page++) {
    const result = await client.listTools({
      params: cursor ? { cursor } : undefined,
      options: { timeout: MCP_LIST_TIMEOUT_MS },
    });
    for (const entry of result.tools) {
      tools.push({
        name: entry.name,
        description: entry.description,
        inputSchema: entry.inputSchema,
        annotations: entry.annotations,
      });
    }
    cursor = result.nextCursor;
    if (!cursor) break;
  }
  return tools;
};
