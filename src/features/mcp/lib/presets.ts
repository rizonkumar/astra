/**
 * One-click MCP servers for Settings → MCP servers. URLs checked against each
 * vendor's docs (December 2026); a preset fills the form and links to where
 * the token comes from.
 */
export type McpPresetId = "github" | "linear" | "context7";

export interface McpPreset {
  id: McpPresetId;
  label: string;
  url: string;
  transport: "http" | "sse";
  /** What the token is called, for the field's label. */
  tokenLabel: string;
  tokenUrl: string;
  tokenHint: string;
  /** The server works without a token (with lower limits). */
  tokenOptional?: boolean;
}

export const MCP_PRESETS: McpPreset[] = [
  {
    id: "github",
    label: "GitHub",
    url: "https://api.githubcopilot.com/mcp/",
    transport: "http",
    tokenLabel: "Personal access token",
    tokenUrl: "https://github.com/settings/personal-access-tokens/new",
    tokenHint:
      "A fine-grained token with access to the repositories the agent should see.",
  },
  {
    id: "linear",
    label: "Linear",
    url: "https://mcp.linear.app/mcp",
    transport: "http",
    tokenLabel: "API key",
    tokenUrl: "https://linear.app/settings/account/security",
    tokenHint:
      "A personal API key from Security & access. Read-only keys keep the agent from changing issues.",
  },
  {
    id: "context7",
    label: "Context7",
    url: "https://mcp.context7.com/mcp",
    transport: "http",
    tokenLabel: "API key",
    tokenUrl: "https://context7.com/dashboard",
    tokenHint: "Optional. A free key raises the rate limits.",
    tokenOptional: true,
  },
];

export const findPreset = (id?: string | null) =>
  MCP_PRESETS.find((preset) => preset.id === id);
