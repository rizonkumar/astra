import type { FileSystemTree } from "@webcontainer/api";

import { buildPaths } from "@/lib/file-paths";

import type { Doc, Id } from "../../../../convex/_generated/dataModel";

type FileDoc = Doc<"files">;

/** What the preview last wrote to the container for one Convex entry. */
export interface MountedEntry {
  path: string;
  type: FileDoc["type"];
  updatedAt: number;
  /** Text content; `undefined` for binaries, which are not mounted. */
  content?: string;
}

/** Entries under a missing parent or in a parent cycle have no path and are skipped. */
export const snapshotFiles = (files: FileDoc[]) => {
  const paths = buildPaths(files);
  const snapshot = new Map<Id<"files">, MountedEntry>();
  for (const file of files) {
    const path = paths.get(file._id);
    if (path === undefined) continue;
    snapshot.set(file._id, {
      path,
      type: file.type,
      updatedAt: file.updatedAt,
      content: file.storageId ? undefined : (file.content ?? ""),
    });
  }
  return snapshot;
};

/** Converts a mounted snapshot into the nested tree `WebContainer.mount` expects. */
export const buildFileTree = (entries: Iterable<MountedEntry>) => {
  const tree: FileSystemTree = {};

  const directoryAt = (parts: string[]) => {
    let current = tree;
    for (const part of parts) {
      const node = current[part];
      if (node && "directory" in node) {
        current = node.directory;
      } else {
        const directory: FileSystemTree = {};
        current[part] = { directory };
        current = directory;
      }
    }
    return current;
  };

  for (const entry of entries) {
    const parts = entry.path.split("/");
    const name = parts.pop();
    if (!name) continue;
    const parent = directoryAt(parts);
    if (entry.type === "folder") {
      directoryAt([...parts, name]);
    } else if (entry.content !== undefined) {
      parent[name] = { file: { contents: entry.content } };
    }
  }
  return tree;
};

export const parentPath = (path: string) =>
  path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : null;
