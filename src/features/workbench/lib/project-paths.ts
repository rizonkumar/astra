import type { Id } from "../../../../convex/_generated/dataModel";

export interface ProjectFilePath {
  id: Id<"files">;
  name: string;
  /** "src/app/page.tsx" */
  path: string;
  /** Index in `path` where the file name starts. */
  nameStart: number;
}

interface Entry {
  _id: Id<"files">;
  name: string;
  type: "file" | "folder";
  parentId?: Id<"files"> | null;
}

/**
 * Every file (or folder) in `entries` with its path. Each folder's path is worked out
 * once; a parent that has not loaded yet (pagination) is skipped rather than
 * leaving a leading slash, and a parent cycle in bad data ends the walk.
 */
export const buildProjectPaths = (
  entries: Entry[],
  type: Entry["type"] = "file",
): ProjectFilePath[] => {
  const byId = new Map(entries.map((entry) => [entry._id, entry]));
  const paths = new Map<Id<"files">, string>();

  const pathOf = (id: Id<"files">): string => {
    const known = paths.get(id);
    if (known !== undefined) return known;
    // Walk up to a known path, the root, a missing parent or a cycle.
    const chain: Entry[] = [];
    const seen = new Set<Id<"files">>();
    let base = "";
    for (let next: Id<"files"> | null | undefined = id; next;) {
      const hit = paths.get(next);
      if (hit !== undefined) {
        base = hit;
        break;
      }
      const entry = byId.get(next);
      if (!entry || seen.has(next)) break;
      seen.add(next);
      chain.push(entry);
      next = entry.parentId;
    }
    let path = base;
    for (let i = chain.length - 1; i >= 0; i--) {
      path = path ? `${path}/${chain[i].name}` : chain[i].name;
      paths.set(chain[i]._id, path);
    }
    return paths.get(id) ?? "";
  };

  return entries
    .filter((entry) => entry.type === type)
    .map((entry): ProjectFilePath => {
      const path = pathOf(entry._id);
      return {
        id: entry._id,
        name: entry.name,
        path,
        nameStart: path.length - entry.name.length,
      };
    })
    .sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }));
};
