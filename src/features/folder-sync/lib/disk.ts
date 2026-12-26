/**
 * File System Access helpers for folder sync: list the folder with the same
 * ignore rules as "Open local folder", read, write and delete by path. Never
 * touches anything under `node_modules`, `.git` or the other always-ignored
 * names, nor what the folder's `.gitignore` files list.
 */
import {
  MAX_IMPORTED_BINARY_BYTES,
  MAX_TEXT_BYTES,
} from "@/features/projects/lib/file-limits";
import {
  gitignores,
  parseGitignore,
  type IgnoreMatcher,
} from "@/features/projects/lib/local-folder/gitignore";
import {
  ALWAYS_IGNORED,
  firstIgnoredSegment,
  MAX_VISITED,
} from "@/features/projects/lib/local-folder/scan";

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
export const isIgnoredPath = (path: string, ignore: IgnoreMatcher) =>
  firstIgnoredSegment(path.split("/"), ignore) !== -1;

/** A relative path sync may touch: no empty, `.`, `..`, NUL or `\\` segments. */
export const isSafePath = (path: string) =>
  path.length > 0 &&
  path
    .split("/")
    .every(
      (part) =>
        part !== "" &&
        part !== "." &&
        part !== ".." &&
        !part.includes("\\") &&
        !part.includes("\0"),
    );

/** The root's rules, until `listDisk` has found those of the folders in it. */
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

/** The folder holds more entries than sync will walk. */
export class TooManyFilesError extends Error {
  constructor() {
    super("The folder has too many files to sync");
  }
}

/**
 * Every syncable file in the folder, by path, and what decided that. Flint's
 * files have to go by the same rules: one that only the disk leaves out would
 * look deleted there.
 */
export const listDisk = async (root: FileSystemDirectoryHandle) => {
  const { add, ignored } = gitignores();
  const files = new Map<string, DiskFile>();
  let visited = 0;
  const visit = async (dir: FileSystemDirectoryHandle, prefix: string) => {
    const entries: [string, FileSystemHandle][] = [];
    for await (const [name, child] of asPermissionHandle(dir).entries()) {
      // A partial listing would read as "deleted on disk", so stop outright.
      if (++visited > MAX_VISITED) throw new TooManyFilesError();
      entries.push([name, child]);
      if (name === ".gitignore" && child.kind === "file") {
        const file = await (child as FileSystemFileHandle).getFile();
        add(prefix, await file.text());
      }
    }
    for (const [name, child] of entries) {
      const path = prefix ? `${prefix}/${name}` : name;
      const isDir = child.kind === "directory";
      if (ALWAYS_IGNORED.has(name) || ignored(path, isDir)) continue;
      if (isDir) {
        await visit(child as FileSystemDirectoryHandle, path);
        continue;
      }
      const file = await (child as FileSystemFileHandle).getFile();
      files.set(path, toDiskFile(path, file));
    }
  };
  await visit(root, "");
  return { files, ignored };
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

const isPermissionDenied = (error: unknown) =>
  error instanceof DOMException &&
  (error.name === "NotAllowedError" || error.name === "SecurityError");

const parentDir = async (
  root: FileSystemDirectoryHandle,
  path: string,
  create: boolean,
) => {
  if (!isSafePath(path)) throw new Error(`Unsafe path: ${path}`);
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

const BYTE_ORDER_MARK = "\uFEFF";

const startsWithMark = async (file: File) => {
  const start = await file.slice(0, 3).arrayBuffer();
  const [a, b, c] = new Uint8Array(start);
  return a === 0xef && b === 0xbb && c === 0xbf;
};

/**
 * Writes a file (creating folders on the way) and returns its new stat. Text
 * keeps the byte order mark the file has, which `decodeText` leaves out.
 */
export const writeDisk = async (
  root: FileSystemDirectoryHandle,
  path: string,
  data: string | Blob | Uint8Array<ArrayBuffer>,
) => {
  const { dir, name } = await parentDir(root, path, true);
  const handle = await dir.getFileHandle(name, { create: true });
  const marked =
    typeof data === "string" &&
    !data.startsWith(BYTE_ORDER_MARK) &&
    (await startsWithMark(await handle.getFile()));
  const writable = await handle.createWritable();
  try {
    await writable.write(marked ? BYTE_ORDER_MARK + data : data);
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
  // Tidying empty folders is best effort: the file is already gone.
  const parents = found.parents;
  try {
    while (parents.length > 0) {
      const name = parents.pop()!;
      const { dir } = await parentDir(
        root,
        [...parents, name].join("/"),
        false,
      );
      const child = await dir.getDirectoryHandle(name);
      const first = await asPermissionHandle(child)
        .entries()
        [Symbol.asyncIterator]()
        .next();
      if (first.done !== true) return;
      await dir.removeEntry(name);
    }
  } catch (error) {
    // Anything else (a folder that filled up again, one that is locked or
    // in use) only means it stays; lost permission still has to surface.
    if (isPermissionDenied(error)) throw error;
  }
};

const decoder = new TextDecoder("utf-8", { fatal: true });
const SNIFF_BYTES = 8_000;

/**
 * The bytes as text, or null for files kept as binaries: NUL bytes, invalid
 * UTF-8, or text over the inline limit (stored like a binary, as uploads do).
 */
export const decodeText = (bytes: Uint8Array) => {
  if (bytes.byteLength > MAX_TEXT_BYTES) return null;
  if (bytes.subarray(0, SNIFF_BYTES).includes(0)) return null;
  try {
    return decoder.decode(bytes);
  } catch {
    return null;
  }
};
