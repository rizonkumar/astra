/**
 * Turns a folder the user picked (File System Access handle, dropped entry or
 * `<input webkitdirectory>` file list) into the files worth importing:
 * dependencies, build output, `.gitignore`d paths and large files are left
 * out, and the total is capped like a GitHub import.
 */
import {
  MAX_IMPORT_BYTES,
  MAX_IMPORTED_BINARY_BYTES,
  MAX_IMPORTED_FILES,
} from "../file-limits";
import { parseGitignore, type IgnoreMatcher } from "./gitignore";

/** Never imported, at any depth. */
export const ALWAYS_IGNORED = new Set([
  "node_modules",
  ".git",
  ".next",
  "dist",
  "build",
  ".turbo",
  ".cache",
  "coverage",
  ".vercel",
  ".DS_Store",
]);

/** Stops walking pathological trees; what is past it counts as over the limit. */
export const MAX_VISITED = 20_000;

export interface FolderFile {
  /** Relative to the picked folder: "src/App.tsx". */
  path: string;
  file: File;
}

export interface SkipCounts {
  /** Files and folders left out by name or `.gitignore`. */
  ignored: number;
  /** Which well-known names were skipped, for the summary line. */
  ignoredNames: string[];
  /** Files over the size limits. */
  tooLarge: number;
  /** Files past the file-count or total-size cap. */
  overLimit: number;
}

export interface FolderScan {
  rootName: string;
  files: FolderFile[];
  skipped: SkipCounts;
}

/** A folder, whichever browser API it came from. */
interface DirSource {
  name: string;
  list: () => Promise<
    ({ dir: DirSource } | { name: string; file: () => Promise<File> })[]
  >;
}

const emptySkips = (): SkipCounts => ({
  ignored: 0,
  ignoredNames: [],
  tooLarge: 0,
  overLimit: 0,
});

class Collector {
  readonly files: FolderFile[] = [];
  readonly skipped = emptySkips();
  private bytes = 0;
  private names = new Set<string>();
  visited = 0;

  ignore(name: string, count = 1) {
    this.skipped.ignored += count;
    if (ALWAYS_IGNORED.has(name) && !this.names.has(name)) {
      this.names.add(name);
      this.skipped.ignoredNames.push(name);
    }
  }

  add(path: string, file: File) {
    if (file.size > MAX_IMPORTED_BINARY_BYTES) {
      this.skipped.tooLarge += 1;
      return;
    }
    if (
      this.files.length >= MAX_IMPORTED_FILES ||
      this.bytes + file.size > MAX_IMPORT_BYTES
    ) {
      this.skipped.overLimit += 1;
      return;
    }
    this.bytes += file.size;
    this.files.push({ path, file });
  }
}

const isIgnoredName = (name: string) => ALWAYS_IGNORED.has(name);

/**
 * Index of the first segment of `parts` that is always ignored or matched by
 * the `.gitignore` rules (a folder when it isn't the last segment), or -1.
 */
export const firstIgnoredSegment = (
  parts: readonly string[],
  ignored: IgnoreMatcher,
) =>
  parts.findIndex(
    (name, index) =>
      isIgnoredName(name) ||
      ignored(parts.slice(0, index + 1).join("/"), index < parts.length - 1),
  );

const walk = async (root: DirSource, signal?: AbortSignal) => {
  const collector = new Collector();
  const rootEntries = await root.list();
  const gitignore = rootEntries.find(
    (entry) => !("dir" in entry) && entry.name === ".gitignore",
  );
  const ignored: IgnoreMatcher =
    gitignore && !("dir" in gitignore)
      ? parseGitignore(await (await gitignore.file()).text())
      : () => false;

  const visit = async (
    entries: Awaited<ReturnType<DirSource["list"]>>,
    prefix: string,
  ) => {
    for (const entry of entries) {
      signal?.throwIfAborted();
      collector.visited += 1;
      const isDir = "dir" in entry;
      const name = isDir ? entry.dir.name : entry.name;
      const path = prefix ? `${prefix}/${name}` : name;
      if (isIgnoredName(name) || ignored(path, isDir)) {
        collector.ignore(name);
        continue;
      }
      if (collector.visited > MAX_VISITED) {
        collector.skipped.overLimit += 1;
        continue;
      }
      if (isDir) {
        await visit(await entry.dir.list(), path);
      } else {
        collector.add(path, await entry.file());
      }
    }
  };

  await visit(rootEntries, "");
  return {
    rootName: root.name,
    files: collector.files,
    skipped: collector.skipped,
  };
};

type HandleIterable = AsyncIterable<[string, FileSystemHandle]>;

const fromHandle = (handle: FileSystemDirectoryHandle): DirSource => ({
  name: handle.name,
  list: async () => {
    const entries: Awaited<ReturnType<DirSource["list"]>> = [];
    for await (const [name, child] of (
      handle as unknown as { entries: () => HandleIterable }
    ).entries()) {
      entries.push(
        child.kind === "directory"
          ? { dir: fromHandle(child as FileSystemDirectoryHandle) }
          : {
              name,
              file: () => (child as FileSystemFileHandle).getFile(),
            },
      );
    }
    return entries;
  },
});

const readEntries = (reader: FileSystemDirectoryReader) =>
  new Promise<FileSystemEntry[]>((resolve, reject) =>
    reader.readEntries(resolve, reject),
  );

const fromEntry = (entry: FileSystemDirectoryEntry): DirSource => ({
  name: entry.name,
  list: async () => {
    const reader = entry.createReader();
    const children: FileSystemEntry[] = [];
    for (
      let batch = await readEntries(reader);
      batch.length;
      batch = await readEntries(reader)
    ) {
      children.push(...batch);
    }
    return children.map((child) =>
      child.isDirectory
        ? { dir: fromEntry(child as FileSystemDirectoryEntry) }
        : {
            name: child.name,
            file: () =>
              new Promise<File>((resolve, reject) =>
                (child as FileSystemFileEntry).file(resolve, reject),
              ),
          },
    );
  },
});

/** Chromium: a folder from `showDirectoryPicker()`. */
export const scanHandle = (
  handle: FileSystemDirectoryHandle,
  signal?: AbortSignal,
) => walk(fromHandle(handle), signal);

/** Drag and drop: a dropped folder entry (`webkitGetAsEntry()`). */
export const scanEntry = (
  entry: FileSystemDirectoryEntry,
  signal?: AbortSignal,
) => walk(fromEntry(entry), signal);

/**
 * Safari / Firefox: the flat list from `<input webkitdirectory>`. The browser
 * has already listed every file, so ignored folders are filtered, not
 * pruned, and each file in them counts as skipped.
 */
export const scanFileList = async (
  list: FileList,
  signal?: AbortSignal,
): Promise<FolderScan> => {
  const collector = new Collector();
  const all = [...list].map((file) => ({
    segments: file.webkitRelativePath.split("/"),
    file,
  }));
  const rootName = all[0]?.segments[0] ?? "folder";
  const gitignoreFile = all.find(
    ({ segments }) => segments.length === 2 && segments[1] === ".gitignore",
  );
  const ignored = gitignoreFile
    ? parseGitignore(await gitignoreFile.file.text())
    : () => false;

  for (const { segments, file } of all) {
    signal?.throwIfAborted();
    collector.visited += 1;
    if (collector.visited > MAX_VISITED) {
      collector.skipped.overLimit += 1;
      continue;
    }
    const parts = segments.slice(1);
    const blocked = firstIgnoredSegment(parts, ignored);
    if (blocked === -1) collector.add(parts.join("/"), file);
    else collector.ignore(parts[blocked]);
  }
  return { rootName, files: collector.files, skipped: collector.skipped };
};
