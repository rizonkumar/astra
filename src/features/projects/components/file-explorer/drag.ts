import type { Id } from "../../../../../convex/_generated/dataModel";

/** A tree row being dragged; `dataTransfer` can't be read until the drop. */
export interface DraggedEntry {
  id: Id<"files">;
  /** Full path, e.g. "src/lib". */
  path: string;
  parentId: Id<"files"> | undefined;
  type: "file" | "folder";
}

let dragged: readonly DraggedEntry[] | null = null;

export const startDrag = (entries: readonly DraggedEntry[]) => {
  dragged = entries;
};

export const endDrag = () => {
  dragged = null;
};

export const getDragged = () => dragged;

/**
 * Whether the dragged row may be dropped into `targetId` (undefined is the
 * project root, whose path is ""). Not onto itself, into its own subtree, or
 * into the folder it is already in.
 */
export const canDropOn = (
  entry: DraggedEntry,
  targetId: Id<"files"> | undefined,
  targetPath: string,
) => {
  if (entry.parentId === targetId) return false;
  if (targetId === entry.id) return false;
  if (entry.type === "folder" && targetPath) {
    return (
      targetPath !== entry.path && !targetPath.startsWith(`${entry.path}/`)
    );
  }
  return true;
};
