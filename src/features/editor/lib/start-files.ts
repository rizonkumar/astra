import type { Id } from "../../../../convex/_generated/dataModel";

/** Files listed under each heading of the "No file open" screen. */
export const MAX_START_FILES = 5;
/** Recent files looked up, so deleted ones don't leave the list short. */
export const MAX_RECENT_LOOKUPS = 10;

export interface StartFile {
  /** Null for a file only the viewed branch has: it opens by path. */
  fileId: Id<"files"> | null;
  path: string;
}

/** A project path as query results have it: undefined while loading. */
type PathResult = { name: string }[] | Error | undefined;

/**
 * The recently opened files that still exist, newest first. `rows` has
 * undefined where one is loading, so its row can be held; `gone` lists the
 * ones that were deleted.
 */
export const recentStartFiles = (
  ids: Id<"files">[],
  results: Record<string, PathResult>,
  hidden: ReadonlySet<string>,
) => {
  const rows: (StartFile | undefined)[] = [];
  const gone: Id<"files">[] = [];
  for (const fileId of ids) {
    const segments = results[fileId];
    if (segments === undefined) {
      rows.push(undefined);
      continue;
    }
    if (segments instanceof Error) continue;
    if (segments.length === 0) {
      gone.push(fileId);
      continue;
    }
    const path = segments.map((segment) => segment.name).join("/");
    if (!hidden.has(path)) rows.push({ fileId, path });
  }
  return { rows: rows.slice(0, MAX_START_FILES), gone };
};

/** The changed files to look up: not the ones listed as recent already. */
export const changedCandidates = (
  paths: Iterable<string>,
  recent: (StartFile | undefined)[],
) => {
  const listed = new Set(recent.map((file) => file?.path));
  return [...paths]
    .filter((path) => !listed.has(path))
    .slice(0, MAX_START_FILES);
};
