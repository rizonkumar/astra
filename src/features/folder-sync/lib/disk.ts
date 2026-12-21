/**
 * File System Access helpers for folder sync: list the folder with the same
 * ignore rules as "Open local folder", read, write and delete by path. Never
 * touches anything under `node_modules`, `.git` or the other always-ignored
 * names, nor what the folder's root `.gitignore` lists.
 */
import {
  MAX_IMPORTED_BINARY_BYTES,
  MAX_TEXT_BYTES,
} from "@/features/projects/lib/file-limits";
import {
  parseGitignore,
  type IgnoreMatcher,
} from "@/features/projects/lib/local-folder/gitignore";
import { ALWAYS_IGNORED } from "@/features/projects/lib/local-folder/scan";

type Mode = { mode: "read" | "readwrite" };
type PermissionHandle = FileSystemDirectoryHandle & {
  queryPermission: (options: Mode) => Promise<PermissionState>;
  requestPermission: (options: Mode) => Promise<PermissionState>;
  entries: () => AsyncIterable<[string, FileSystemHandle]>;
};

const asPermissionHandle = (handle: FileSystemDirectoryHandle) =>
  handle as PermissionHandle;

const READ_WRITE: Mode = { mode: "readwrite" };

export const queryWritePermission = (handle: FileSystemDirectoryHandle) =>
  asPermissionHandle(handle).queryPermission(READ_WRITE);

/** Must run inside a click (user activation) or the browser denies it. */
export const requestWritePermission = (handle: FileSystemDirectoryHandle) =>
  asPermissionHandle(handle).requestPermission(READ_WRITE);

/** Opens the folder picker with write access, for "Choose folder". */
export const pickFolder = () =>
  (
    window as unknown as {
      showDirectoryPicker: (options: {
        id?: string;
        mode: "readwrite";
      }) => Promise<FileSystemDirectoryHandle>;
    }
  ).showDirectoryPicker({ id: "flint-sync", mode: "readwrite" });

/** True when sync must never read or write this path. */
export const isIgnoredPath = (path: string, ignore: IgnoreMatcher) => {
  const parts = path.split("/");
  return parts.some(
    (name, index) =>
      ALWAYS_IGNORED.has(name) ||
      ignore(parts.slice(0, index + 1).join("/"), index < parts.length - 1),
  );
};

export const loadIgnore = async (
  root: FileSystemDirectoryHandle,
): Promise<IgnoreMatcher> => {
  try {
    const file = await (await root.getFileHandle(".gitignore")).getFile();
    return parseGitignore(await file.text());
  } catch {
    return () => false;
  }
};

export interface DiskFile {
  path: string;
  mtime: number;
  size: number;
  /** Over the size limits: listed so it doesn't look deleted, never synced. */
  tooLarge: boolean;
  file: File;
}

/** Every syncable file in the folder, by path. */
export const listDisk = async (
  root: FileSystemDirectoryHandle,
  ignore: IgnoreMatcher,
) => {
  const files = new Map<string, DiskFile>();
  const visit = async (dir: FileSystemDirectoryHandle, prefix: string) => {
    for await (const [name, child] of asPermissionHandle(dir).entries()) {
      const path = prefix ? `${prefix}/${name}` : name;
      const isDir = child.kind === "directory";
      if (ALWAYS_IGNORED.has(name) || ignore(path, isDir)) continue;
      if (isDir) {
        await visit(child as FileSystemDirectoryHandle, path);
        continue;
      }
      const file = await (child as FileSystemFileHandle).getFile();
      files.set(path, toDiskFile(path, file));
    }
  };
  await visit(root, "");
  return files;
};

const toDiskFile = (path: string, file: File): DiskFile => ({
  path,
  mtime: file.lastModified,
  size: file.size,
  tooLarge: file.size > Math.max(MAX_IMPORTED_BINARY_BYTES, MAX_TEXT_BYTES),
  file,
});

const isNotFound = (error: unknown) =>
  error instanceof DOMException &&
  (error.name === "NotFoundError" || error.name === "TypeMismatchError");

const parentDir = async (
  root: FileSystemDirectoryHandle,
  path: string,
  create: boolean,
) => {
  const parts = path.split("/");
  const name = parts.pop()!;
  let dir = root;
  for (const part of parts) {
    dir = await dir.getDirectoryHandle(part, { create });
  }
  return { dir, name, parents: parts };
};

/** One file's stat, or null when it isn't on disk. */
export const statDisk = async (
  root: FileSystemDirectoryHandle,
  path: string,
): Promise<DiskFile | null> => {
  try {
    const { dir, name } = await parentDir(root, path, false);
    const file = await (await dir.getFileHandle(name)).getFile();
    return toDiskFile(path, file);
  } catch (error) {
    if (isNotFound(error)) return null;
    throw error;
  }
};

/** Writes a file (creating folders on the way) and returns its new stat. */
export const writeDisk = async (
  root: FileSystemDirectoryHandle,
  path: string,
  data: string | Blob | Uint8Array<ArrayBuffer>,
) => {
  const { dir, name } = await parentDir(root, path, true);
  const handle = await dir.getFileHandle(name, { create: true });
  const writable = await handle.createWritable();
  try {
    await writable.write(data);
    await writable.close();
  } catch (error) {
    await writable.abort().catch(() => undefined);
    throw error;
  }
  return toDiskFile(path, await handle.getFile());
};

/** Deletes a file, then any folders it leaves empty. */
export const deleteDisk = async (
  root: FileSystemDirectoryHandle,
  path: string,
) => {
  let found;
  try {
    found = await parentDir(root, path, false);
    await found.dir.removeEntry(found.name);
  } catch (error) {
    if (isNotFound(error)) return;
    throw error;
  }
  const parents = found.parents;
  while (parents.length > 0) {
    const name = parents.pop()!;
    const { dir } = await parentDir(root, [...parents, name].join("/"), false);
    const child = await dir.getDirectoryHandle(name);
    const first = await asPermissionHandle(child)
      .entries()
      [Symbol.asyncIterator]()
      .next();
    const empty = first.done === true;
    if (!empty) return;
    await dir.removeEntry(name);
  }
};

const decoder = new TextDecoder("utf-8", { fatal: true });
const SNIFF_BYTES = 8_000;

/** The bytes as text, or null for binaries (NUL bytes or invalid UTF-8). */
export const decodeText = (bytes: Uint8Array) => {
  if (bytes.subarray(0, SNIFF_BYTES).includes(0)) return null;
  try {
    return decoder.decode(bytes);
  } catch {
    return null;
  }
};
