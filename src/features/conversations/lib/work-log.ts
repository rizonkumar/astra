import type { ToolActivityItem } from "../types";

/** Tools whose calls change files; their paths make up a run's changes. */
export const WRITE_TOOLS = new Set([
  "createFiles",
  "updateFile",
  "renameFile",
  "deleteFiles",
  "createFolder",
]);

interface Group {
  label: (count: number) => string;
  /** Count distinct paths instead of calls. */
  byPath: boolean;
}

const GROUPS: Record<string, Group> = {
  listFiles: { label: () => "Listed files", byPath: false },
  readFiles: {
    label: (n) => `Read ${n} ${n === 1 ? "file" : "files"}`,
    byPath: true,
  },
  searchFiles: {
    label: (n) => `Searched ${n === 1 ? "once" : `${n}×`}`,
    byPath: false,
  },
  scrapeUrls: {
    label: (n) => `Fetched ${n} ${n === 1 ? "page" : "pages"}`,
    byPath: false,
  },
  runCommand: {
    label: (n) => `Ran ${n} ${n === 1 ? "command" : "commands"}`,
    byPath: false,
  },
  createFiles: { label: (n) => `Created ${n}`, byPath: true },
  updateFile: { label: (n) => `Edited ${n}`, byPath: true },
  renameFile: { label: (n) => `Renamed ${n}`, byPath: true },
  deleteFiles: { label: (n) => `Deleted ${n}`, byPath: true },
  createFolder: {
    label: (n) => `Added ${n} ${n === 1 ? "folder" : "folders"}`,
    byPath: false,
  },
};

/**
 * One line for a reply's tool activity, e.g. "Read 4 files · Edited 2 ·
 * Created 1", in the order the agent first did each kind of thing.
 */
export const summarizeWorkLog = (activity: ToolActivityItem[]) => {
  const tallies = new Map<string, { calls: number; paths: Set<string> }>();
  for (const item of activity) {
    if (item.status === "error") continue;
    const tally = tallies.get(item.tool) ?? { calls: 0, paths: new Set() };
    tally.calls += 1;
    item.paths?.forEach((path) => tally.paths.add(path));
    tallies.set(item.tool, tally);
  }

  const parts = [...tallies].map(([tool, tally]) => {
    const group = GROUPS[tool];
    if (!group) return `${tool} ×${tally.calls}`;
    const count =
      group.byPath && tally.paths.size > 0 ? tally.paths.size : tally.calls;
    return group.label(count);
  });

  const failed =
    activity.length - activity.filter((a) => a.status !== "error").length;
  if (failed > 0) parts.push(`${failed} failed`);
  return parts.join(" · ");
};

/** Distinct paths a reply's write tools touched, in first-touched order. */
export const changedPaths = (activity: ToolActivityItem[]) => [
  ...new Set(
    activity
      .filter((item) => item.status === "ok" && WRITE_TOOLS.has(item.tool))
      .flatMap((item) => item.paths ?? []),
  ),
];
