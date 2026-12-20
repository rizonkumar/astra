import type { FunctionReturnType } from "convex/server";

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

const README = /^readme(\.md|\.txt)?$/i;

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

/** "src/app/page.tsx" for an entry, by walking its parents. */
export const entryPath = (
  entry: SharedEntry,
  byId: Map<SharedEntryId, SharedEntry>,
) => {
  const names = [entry.name];
  let parent = entry.parentId ? byId.get(entry.parentId) : undefined;
  while (parent) {
    names.unshift(parent.name);
    parent = parent.parentId ? byId.get(parent.parentId) : undefined;
  }
  return names.join("/");
};
