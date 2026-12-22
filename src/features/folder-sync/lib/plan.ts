/**
 * Folder sync's decision table, kept pure so it can be tested: given what
 * Flint has, what the disk has and the snapshot of the last sync, say what
 * to do with each path.
 *
 * | at last sync | Flint     | disk      | action                        |
 * | ------------ | --------- | --------- | ----------------------------- |
 * | unknown      | yes       | yes       | compare contents              |
 * | unknown      | yes       | no        | push (write to disk)          |
 * | unknown      | no        | yes       | pull (bring into Flint)       |
 * | known        | changed   | same      | push, or delete on disk       |
 * | known        | same      | changed   | pull, or delete in Flint      |
 * | known        | changed   | changed   | conflict (both gone: forget)  |
 */
import type { Snapshot } from "./handle-store";

export interface FlintSide {
  /** Content key (`textKey` / `blobKey`). */
  key: string;
}

export interface DiskSide {
  mtime: number;
  size: number;
  tooLarge?: boolean;
}

export type ConflictReason =
  /** Edited in both places, or both created with different contents. */
  | "both-changed"
  /** Deleted in Flint, edited on disk. */
  | "deleted-in-flint"
  /** Deleted on disk, edited in Flint. */
  | "deleted-on-disk";

export type SyncAction =
  | { kind: "push"; path: string }
  | { kind: "deleteDisk"; path: string }
  | { kind: "pull"; path: string }
  | { kind: "deleteFlint"; path: string }
  | { kind: "compare"; path: string }
  | { kind: "forget"; path: string }
  | { kind: "conflict"; path: string; reason: ConflictReason };

export const flintChanged = (
  snapshot: Snapshot,
  path: string,
  flint: FlintSide | undefined,
) => !flint || flint.key !== snapshot[path]?.flint;

export const diskChanged = (
  snapshot: Snapshot,
  path: string,
  disk: DiskSide | undefined,
) => {
  const known = snapshot[path];
  return !disk || disk.mtime !== known?.mtime || disk.size !== known?.size;
};

/** The action for one path, or null when both sides match the last sync. */
export const planPath = (
  path: string,
  snapshot: Snapshot,
  flint: FlintSide | undefined,
  disk: DiskSide | undefined,
): SyncAction | null => {
  // Files too large to sync stay as they are on both sides, except one that
  // Flint wrote itself and that nobody touched since.
  if (disk?.tooLarge && diskChanged(snapshot, path, disk)) return null;
  if (!snapshot[path]) {
    if (flint && disk) return { kind: "compare", path };
    if (flint) return { kind: "push", path };
    if (disk) return { kind: "pull", path };
    return null;
  }
  const inFlint = flintChanged(snapshot, path, flint);
  const onDisk = diskChanged(snapshot, path, disk);
  if (!inFlint && !onDisk) return null;
  if (inFlint && !onDisk) {
    return flint ? { kind: "push", path } : { kind: "deleteDisk", path };
  }
  if (onDisk && !inFlint) {
    return disk ? { kind: "pull", path } : { kind: "deleteFlint", path };
  }
  if (!flint && !disk) return { kind: "forget", path };
  if (flint && disk) return { kind: "compare", path };
  return {
    kind: "conflict",
    path,
    reason: flint ? "deleted-on-disk" : "deleted-in-flint",
  };
};

/** Every action over the given paths (default: every path any side knows). */
export const planSync = ({
  snapshot,
  flint,
  disk,
  paths,
}: {
  snapshot: Snapshot;
  flint: ReadonlyMap<string, FlintSide>;
  disk: ReadonlyMap<string, DiskSide>;
  paths?: Iterable<string>;
}) => {
  const all =
    paths ??
    new Set([...Object.keys(snapshot), ...flint.keys(), ...disk.keys()]);
  const actions: SyncAction[] = [];
  for (const path of all) {
    const action = planPath(path, snapshot, flint.get(path), disk.get(path));
    if (action) actions.push(action);
  }
  return actions;
};

/** Paths whose Flint side differs from the last sync (what a push would send). */
export const changedInFlint = (
  snapshot: Snapshot,
  flint: ReadonlyMap<string, FlintSide>,
) => {
  const paths = new Set<string>();
  for (const [path, side] of flint) {
    if (flintChanged(snapshot, path, side)) paths.add(path);
  }
  for (const path of Object.keys(snapshot)) {
    if (!flint.has(path)) paths.add(path);
  }
  return paths;
};
