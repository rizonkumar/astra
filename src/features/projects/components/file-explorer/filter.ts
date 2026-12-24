import type { Id } from "../../../../../convex/_generated/dataModel";
import type { FileEntry } from "../../../../../convex/lib/files";

type FileId = Id<"files">;

/** What a row needs to know; the filter's rows come without the rest. */
export type TreeItem = Pick<
  FileEntry,
  "_id" | "name" | "type" | "parentId" | "storageId"
> & { isBinary?: boolean };

/** Matches drawn at most: each is a row with its menu. */
export const MAX_FILTER_ROWS = 200;

export interface TreeFilter {
  /** What shows in each folder on the way to a match, in the tree's order. */
  children: ReadonlyMap<FileId | undefined, readonly TreeItem[]>;
  /** The matching part of each matching name, as [start, end). */
  ranges: ReadonlyMap<FileId, readonly [number, number]>;
  /** The matches that show, top to bottom. */
  matches: readonly TreeItem[];
  /** The folders that hold them. */
  open: ReadonlySet<FileId>;
  /** All matches, also the ones past the limit. */
  total: number;
  /** Every name in a folder, also the ones that don't match. */
  namesIn: (parentId: FileId | undefined) => string[];
}

const collator = new Intl.Collator(undefined, { numeric: true });

const compare = (a: TreeItem, b: TreeItem) => {
  if (a.type !== b.type) return a.type === "folder" ? -1 : 1;
  return collator.compare(a.name, b.name);
};

const rangeOf = (name: string, needle: string) => {
  const lower = name.toLowerCase();
  const start = lower.indexOf(needle);
  if (start === -1) return null;
  // A few letters get longer in lower case, which moves what follows them.
  return lower.length === name.length
    ? ([start, start + needle.length] as const)
    : ([0, 0] as const);
};

/**
 * The files and folders with `query` in their name, each inside the folders
 * that hold it. `entries` can be a part of the project while it loads: what
 * is in a folder that isn't there yet waits for it.
 */
export const filterTree = (
  entries: readonly TreeItem[],
  query: string,
  limit = MAX_FILTER_ROWS,
): TreeFilter => {
  const needle = query.toLowerCase();
  const byId = new Map(entries.map((entry) => [entry._id, entry]));

  const found = new Map<FileId, readonly [number, number]>();
  /** Matches and the folders above them. */
  const kept = new Map<FileId | undefined, TreeItem[]>();
  /** Whether a folder leads up to the root. */
  const reaches = new Map<FileId | undefined, boolean>([[undefined, true]]);
  const reachesRoot = (from: FileId | undefined) => {
    const way: FileId[] = [];
    const seen = new Set<FileId>();
    let at = from;
    while (at !== undefined && !reaches.has(at)) {
      const folder = byId.get(at);
      if (!folder || seen.has(at)) break;
      seen.add(at);
      way.push(at);
      at = folder.parentId;
    }
    const result = reaches.get(at) ?? false;
    for (const id of way) reaches.set(id, result);
    return result;
  };
  const placed = new Set<FileId>();
  const place = (entry: TreeItem) => {
    let next: TreeItem | undefined = entry;
    while (next && !placed.has(next._id)) {
      placed.add(next._id);
      const siblings = kept.get(next.parentId);
      if (siblings) siblings.push(next);
      else kept.set(next.parentId, [next]);
      next = next.parentId && byId.get(next.parentId);
    }
  };
  for (const entry of entries) {
    const range = rangeOf(entry.name, needle);
    if (!range || !reachesRoot(entry.parentId)) continue;
    found.set(entry._id, range);
    place(entry);
  }

  // Down the tree in its order, until enough of them show.
  const children = new Map<FileId | undefined, TreeItem[]>([[undefined, []]]);
  const ranges = new Map<FileId, readonly [number, number]>();
  const matches: TreeItem[] = [];
  const open = new Set<FileId>();
  const walk = (parentId: FileId | undefined) => {
    const shown: TreeItem[] = [];
    for (const entry of (kept.get(parentId) ?? []).sort(compare)) {
      if (matches.length >= limit) break;
      const range = found.get(entry._id);
      if (range) {
        ranges.set(entry._id, range);
        matches.push(entry);
      }
      shown.push(entry);
      if (kept.has(entry._id)) walk(entry._id);
    }
    if (shown.length === 0) return;
    children.set(parentId, shown);
    if (parentId !== undefined) open.add(parentId);
  };
  walk(undefined);

  return {
    children,
    ranges,
    matches,
    open,
    total: found.size,
    namesIn: (parentId) =>
      entries
        .filter((entry) => entry.parentId === parentId)
        .map((entry) => entry.name),
  };
};

/** The folders above an entry, and the entry itself, from the root down. */
export const wayTo = (
  entries: readonly TreeItem[],
  id: FileId | undefined,
): FileId[] => {
  const byId = new Map(entries.map((entry) => [entry._id, entry]));
  const way: FileId[] = [];
  let next = id;
  while (next !== undefined && !way.includes(next)) {
    way.unshift(next);
    next = byId.get(next)?.parentId;
  }
  return way;
};

/** The match above or below the selected one; the first when none is. */
export const nextMatch = (
  matches: readonly TreeItem[],
  selected: FileId | null,
  step: 1 | -1,
): TreeItem | undefined => {
  const at = matches.findIndex(({ _id }) => _id === selected);
  if (at === -1) return matches[0];
  return matches[Math.min(matches.length - 1, Math.max(0, at + step))];
};
