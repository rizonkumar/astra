/**
 * MCP limits and naming shared by Convex, the agent run and Settings.
 */

/** Servers one user can connect. */
export const MAX_MCP_SERVERS = 20;

/** Every tool the model sees in one run, built-in and MCP together. */
export const MAX_AGENT_TOOLS = 40;

/**
 * MCP tools one run can add. The built-in tools take the rest of
 * `MAX_AGENT_TOOLS`; the run trims to whichever is lower.
 */
export const MAX_MCP_TOOLS = 25;

/** Agent runs in a row that can't reach a server before it is paused. */
export const MCP_PAUSE_AFTER_FAILED_RUNS = 3;

/** Work-log tool name for a server a run skipped because it couldn't reach it. */
export const MCP_CONNECT_ACTIVITY = "mcpConnect";

export const MAX_MCP_NAME = 40;
export const MAX_MCP_URL = 500;
export const MAX_MCP_HEADERS = 10;

/** Lowercase letters, digits and underscores only, e.g. "My Docs!" → "my_docs". */
export const slugifyMcpName = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 20) || "server";

/**
 * The name the model calls an MCP tool by: `mcp_<server>_<tool>`, so two
 * servers' tools (or a built-in) can't clash. Providers accept at most 64
 * characters from [a-zA-Z0-9_-].
 */
export const mcpToolName = (serverName: string, toolName: string) =>
  `mcp_${slugifyMcpName(serverName)}_${toolName.replace(/[^a-zA-Z0-9_-]/g, "_")}`.slice(
    0,
    64,
  );

/**
 * How much of a call's arguments the approval card may hold. The server cuts
 * longer ones to fit, with a note that something is missing.
 */
export const MAX_APPROVAL_ARGS = 8_100;

/** Last 4 characters of a secret, the only part ever shown. */
export const secretHint = (value: string) =>
  value.length <= 4 ? "…" : value.slice(-4);

/** The two answers of an MCP approval card. */
export const MCP_APPROVE = "Approve";
export const MCP_DENY = "Deny";
