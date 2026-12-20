import type { FileSystemTree } from "@webcontainer/api";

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

/** Map of file id → slash-separated path from the project root. */
export const buildPaths = (files: FileDoc[]) => {
  const byId = new Map(files.map((file) => [file._id, file]));
  const paths = new Map<Id<"files">, string>();

  const pathOf = (file: FileDoc): string => {
    const cached = paths.get(file._id);
    if (cached) return cached;
    const parent = file.parentId ? byId.get(file.parentId) : undefined;
    const path = parent ? `${pathOf(parent)}/${file.name}` : file.name;
    paths.set(file._id, path);
    return path;
  };

  files.forEach(pathOf);
  return paths;
};

export const snapshotFiles = (files: FileDoc[]) => {
  const paths = buildPaths(files);
  return new Map<Id<"files">, MountedEntry>(
    files.map((file) => [
      file._id,
      {
        path: paths.get(file._id) ?? file.name,
        type: file.type,
        updatedAt: file.updatedAt,
        content: file.storageId ? undefined : (file.content ?? ""),
      },
    ]),
  );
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
