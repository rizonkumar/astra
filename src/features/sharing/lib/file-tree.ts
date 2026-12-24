import type { FunctionReturnType } from "convex/server";

import { resolvePath } from "@/lib/file-paths";

import type { api } from "../../../../convex/_generated/api";

type SharedProject = NonNullable<
  FunctionReturnType<typeof api.sharing.getShared>
>;
export type SharedEntry = SharedProject["entries"][number];
export type SharedEntryId = SharedEntry["_id"];

/** Folders first, then files, each in natural order. */
const compareEntries = (a: SharedEntry, b: SharedEntry) => {
  if (a.type !== b.type) return a.type === "folder" ? -1 : 1;
  return a.name.localeCompare(b.name, undefined, { numeric: true });
};

/** Children of each folder (`null` = project root), sorted for display. */
export const groupByParent = (entries: SharedEntry[]) => {
  const children = new Map<SharedEntryId | null, SharedEntry[]>();
  for (const entry of entries) {
    const siblings = children.get(entry.parentId) ?? [];
    siblings.push(entry);
    children.set(entry.parentId, siblings);
  }
  for (const siblings of children.values()) siblings.sort(compareEntries);
  return children;
};

/** Files the shared page shows as a picture. */
export const SHARED_IMAGE = /\.(png|jpe?g|gif|webp|avif|svg|ico)$/i;

const README = /^readme(\.(md|mdx|markdown|txt))?$/i;

/** The file to open first: a root README, else the first root file. */
export const pickInitialFile = (
  children: Map<SharedEntryId | null, SharedEntry[]>,
) => {
  const rootFiles = (children.get(null) ?? []).filter(
    (entry) => entry.type === "file" && !entry.binary,
  );
  return (rootFiles.find((entry) => README.test(entry.name)) ?? rootFiles[0])
    ?._id;
};

/** The folders around an entry. */
export const parentsOf = (
  entry: SharedEntry,
  byId: Map<SharedEntryId, SharedEntry>,
) => {
  const parents: SharedEntryId[] = [];
  let id = entry.parentId;
  while (id && !parents.includes(id)) {
    parents.push(id);
    id = byId.get(id)?.parentId ?? null;
  }
  return parents;
};

/** "src/app/page.tsx" for an entry, by walking its parents. */
export const entryPath = (
  entry: SharedEntry,
  byId: Map<SharedEntryId, SharedEntry>,
) => resolvePath(entry, byId) ?? entry.name;
