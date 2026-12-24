import type { Id } from "../../../../../convex/_generated/dataModel";
import type { FileEntry } from "../../../../../convex/lib/files";
import { canDropOn, type DraggedEntry } from "./drag";

type FileId = Id<"files">;

/** A row of the tree, as the actions on several of them need it. */
export type TreeEntry = Pick<
  FileEntry,
  "_id" | "type" | "parentId" | "name"
> & {
  /** Full path, e.g. "src/lib". */
  path: string;
  /** A stored binary: it has no text to give the agent. */
  binary: boolean;
};

/** The rows from `anchor` to `target`, both included, in either direction. */
export const rangeBetween = <RowId extends string>(
  rows: readonly RowId[],
  anchor: RowId | null,
  target: RowId,
) => {
  const to = rows.indexOf(target);
  const from = anchor === null ? -1 : rows.indexOf(anchor);
  if (from === -1 || to === -1) return [target];
  return rows.slice(Math.min(from, to), Math.max(from, to) + 1);
};

/**
 * `entries` without what is inside another of them: a folder takes along
 * everything in it, so nothing is acted on twice.
 */
export const topmost = <T extends { path: string }>(entries: readonly T[]) => {
  const paths = new Set(entries.map((entry) => entry.path));
  return entries.filter(({ path }) => {
    for (
      let at = path.lastIndexOf("/");
      at > 0;
      at = path.lastIndexOf("/", at - 1)
    ) {
      if (paths.has(path.slice(0, at))) return false;
    }
    return true;
  });
};

/**
 * Where focus goes when rows are deleted: the first row below `focused` that
 * stays, else the first one above it.
 */
export const rowAfterDelete = <T extends { _id: FileId; path: string }>(
  rows: readonly T[],
  focused: FileId | null,
  deleted: readonly { path: string }[],
) => {
  const isGone = ({ path }: T) =>
    deleted.some(
      (entry) => path === entry.path || path.startsWith(`${entry.path}/`),
    );
  const at = rows.findIndex((row) => row._id === focused);
  const from = at === -1 ? rows.findIndex(isGone) : at;
  return (
    rows.slice(from).find((row) => !isGone(row)) ??
    rows.slice(0, from).findLast((row) => !isGone(row)) ??
    null
  );
};

const count = (amount: number, noun: string) =>
  `${amount} ${noun}${amount === 1 ? "" : "s"}`;

/** "2 files and 1 folder". */
export const describeEntries = (entries: readonly { type: string }[]) => {
  const folders = entries.filter((entry) => entry.type === "folder").length;
  const files = entries.length - folders;
  return [files && count(files, "file"), folders && count(folders, "folder")]
    .filter(Boolean)
    .join(" and ");
};

export const toDragged = ({
  _id,
  path,
  parentId,
  type,
}: TreeEntry): DraggedEntry => ({ id: _id, path, parentId, type });

/**
 * Whether rows may go into a folder together: none of them into itself, and
 * at least one that isn't there yet (the others just stay).
 */
export const canDropAll = (
  entries: readonly DraggedEntry[],
  targetId: FileId | undefined,
  targetPath: string,
) =>
  entries.every(
    (entry) =>
      entry.parentId === targetId || canDropOn(entry, targetId, targetPath),
  ) && entries.some((entry) => entry.parentId !== targetId);

/** Folders opened to find files in, at most: enough for a few files. */
const MAX_FOLDER_LOOKUPS = 30;

/**
 * The text files a selection stands for, at most `limit`: the selected ones
 * first, then what is in the selected folders. `more` when some were left out.
 */
export const collectTextFiles = async (
  entries: readonly TreeEntry[],
  limit: number,
  listFolder: (id: FileId) => Promise<FileEntry[]>,
) => {
  const files = new Map<FileId, string>();
  let more = false;
  const add = (id: FileId, path: string) => {
    if (files.has(id)) return;
    if (files.size >= limit) more = true;
    else files.set(id, path);
  };
  for (const { _id, type, path, binary } of entries) {
    if (type === "file" && !binary) add(_id, path);
  }
  const folders = topmost(entries)
    .filter((entry) => entry.type === "folder")
    .map(({ _id, path }) => ({ _id, path }));
  let lookups = 0;
  // Grows while it is walked: each folder adds the ones inside it.
  for (const folder of folders) {
    if (more) break;
    if (++lookups > MAX_FOLDER_LOOKUPS) {
      more = true;
      break;
    }
    for (const child of await listFolder(folder._id)) {
      const path = `${folder.path}/${child.name}`;
      if (child.type === "folder") folders.push({ _id: child._id, path });
      else if (!child.storageId) add(child._id, path);
    }
  }
  return { files: [...files].map(([id, path]) => ({ id, path })), more };
};
