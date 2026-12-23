import { MCP_CONNECT_ACTIVITY } from "../../../../convex/lib/mcp";
import type { ToolActivityItem } from "../types";

/** Tools whose calls change files; their paths make up a run's changes. */
export const WRITE_TOOLS = new Set([
  "createFiles",
  "updateFile",
  "renameFile",
  "deleteFiles",
  "createFolder",
  "updateRules",
  "saveFigmaImages",
]);

/** The paths a write call names; for a rename the new name too. */
export const writePaths = (input: unknown): string[] => {
  const { path, paths, files, newName } = (input ?? {}) as Record<
    string,
    unknown
  >;
  return [
    path,
    newName,
    ...(Array.isArray(paths) ? paths : []),
    ...(Array.isArray(files)
      ? files.map((file: { path?: unknown } | null) => file?.path)
      : []),
  ].filter((value) => typeof value === "string");
};

/** Whether a write call can change what the code check says. */
export const touchesCode = (toolName: string, input: unknown) => {
  if (!WRITE_TOOLS.has(toolName) || toolName === "createFolder") return false;
  return writePaths(input).some(
    (value) =>
      /\.(?:[cm]?[jt]s|[jt]sx)$|(?:^|\/)(?:package|[jt]sconfig[\w.-]*)\.json$/.test(
        value,
      ) ||
      // A folder: whatever it holds moved or went with it.
      !/\.[^/]+$/.test(value),
  );
};

/** Every MCP tool call shares one tally, whatever the server or tool. */
const MCP_CALL_GROUP = "mcpCall";

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

const times = (n: number) => (n === 1 ? "once" : `${n} times`);

interface Group {
  label: (count: number) => string;
  /** Count distinct paths instead of calls. */
  byPath: boolean;
}

const GROUPS: Record<string, Group> = {
  listFiles: { label: (n) => `Listed files ${times(n)}`, byPath: false },
  readFiles: {
    label: (n) => `Read ${plural(n, "file", "files")}`,
    byPath: true,
  },
  searchFiles: { label: (n) => `Searched code ${times(n)}`, byPath: false },
  searchByMeaning: {
    label: (n) => `Searched by meaning ${times(n)}`,
    byPath: false,
  },
  searchWeb: {
    label: (n) => `Searched the web ${times(n)}`,
    byPath: false,
  },
  scrapeUrls: {
    label: (n) => `Fetched ${plural(n, "page", "pages")}`,
    byPath: false,
  },
  npmVersions: {
    label: (n) => `Checked npm ${times(n)}`,
    byPath: false,
  },
  readPullRequest: {
    label: (n) => `Read the pull request ${times(n)}`,
    byPath: false,
  },
  readPullFile: {
    label: (n) => `Read ${plural(n, "file", "files")}`,
    byPath: false,
  },
  commentOnPull: {
    label: (n) => `Drafted ${plural(n, "comment", "comments")}`,
    byPath: false,
  },
  describeDatabase: {
    label: (n) => `Read the database ${times(n)}`,
    byPath: false,
  },
  queryDatabase: {
    label: (n) => `Queried the database ${times(n)}`,
    byPath: false,
  },
  changeDatabase: {
    label: (n) => plural(n, "database change", "database changes"),
    byPath: false,
  },
  runCommand: {
    label: (n) => `Ran ${plural(n, "command", "commands")}`,
    byPath: false,
  },
  checkCode: {
    label: (n) => `Checked the code ${times(n)}`,
    byPath: false,
  },
  viewPreview: {
    label: (n) => `Looked at ${plural(n, "page", "pages")}`,
    byPath: false,
  },
  createFiles: {
    label: (n) => `Created ${plural(n, "file", "files")}`,
    byPath: true,
  },
  saveFigmaImages: {
    label: (n) => `Saved ${plural(n, "Figma image", "Figma images")}`,
    byPath: true,
  },
  updateFile: {
    label: (n) => `Edited ${plural(n, "file", "files")}`,
    byPath: true,
  },
  renameFile: {
    label: (n) => `Renamed ${plural(n, "file", "files")}`,
    byPath: true,
  },
  deleteFiles: {
    label: (n) => `Deleted ${plural(n, "file", "files")}`,
    byPath: true,
  },
  createFolder: {
    label: (n) => `Added ${plural(n, "folder", "folders")}`,
    byPath: false,
  },
  updateRules: {
    label: (n) => `Saved ${plural(n, "rule", "rules")}`,
    byPath: false,
  },
  askUser: {
    label: (n) => `Asked ${plural(n, "question", "questions")}`,
    byPath: false,
  },
  [MCP_CALL_GROUP]: {
    label: (n) => `Called ${plural(n, "MCP tool", "MCP tools")}`,
    byPath: false,
  },
  [MCP_CONNECT_ACTIVITY]: {
    label: (n) => `Skipped ${plural(n, "MCP server", "MCP servers")}`,
    byPath: false,
  },
};

/**
 * One line for a reply's tool activity with real units, e.g. "Read 3 files ·
 * Edited 2 files · Ran 1 command", in the order each kind first happened.
 */
export const summarizeWorkLog = (activity: ToolActivityItem[]) => {
  const tallies = new Map<
    string,
    { calls: number; paths: Set<string>; summary: string }
  >();
  // A skipped MCP server is never a failure, even from older runs that
  // logged it as one.
  const isFailure = (item: ToolActivityItem) =>
    item.status === "error" && item.tool !== MCP_CONNECT_ACTIVITY;
  for (const item of activity) {
    if (isFailure(item)) continue;
    const key =
      item.mcp && item.tool !== MCP_CONNECT_ACTIVITY
        ? MCP_CALL_GROUP
        : item.tool;
    const tally = tallies.get(key) ?? {
      calls: 0,
      paths: new Set(),
      summary: item.summary,
    };
    tally.calls += 1;
    item.paths?.forEach((path) => tally.paths.add(path));
    tallies.set(key, tally);
  }

  const parts = [...tallies].map(([tool, tally]) => {
    // Logged once per run: "Read project rules" or "Read my rules".
    if (tool === "readRules") return tally.summary;
    const group = GROUPS[tool];
    if (!group) return `Used ${tool} ${times(tally.calls)}`;
    const count =
      group.byPath && tally.paths.size > 0 ? tally.paths.size : tally.calls;
    return group.label(count);
  });

  const failed = activity.filter(isFailure).length;
  if (failed > 0) parts.push(`${failed} failed`);
  return parts.join(" · ");
};

/** Splits "Edited src/App.tsx" into a verb and its object for a work-log row. */
export const splitSummary = (summary: string) => {
  const match = /^(\S+(?: to| folder)?)\s+(.+)$/.exec(summary);
  return match
    ? { verb: match[1], object: match[2] }
    : { verb: summary, object: "" };
};

/** Distinct paths a reply's write tools touched, in first-touched order. */
export const changedPaths = (activity: ToolActivityItem[]) => [
  ...new Set(
    activity
      .filter((item) => item.status === "ok" && WRITE_TOOLS.has(item.tool))
      .flatMap((item) => item.paths ?? []),
  ),
];
