import { MAX_IMPORTED_FILES } from "./file-limits";
import { ALWAYS_IGNORED, MAX_VISITED } from "./local-folder/scan";

/** Thrown while walking a dropped tree that is far bigger than an upload. */
export class TooManyFilesError extends Error {
  constructor() {
    super(`Too many files: uploads are limited to ${MAX_IMPORTED_FILES}`);
  }
}

export interface PendingUpload {
  segments: string[];
  file: File;
}

const readEntries = (reader: FileSystemDirectoryReader) =>
  new Promise<FileSystemEntry[]>((resolve, reject) =>
    reader.readEntries(resolve, reject),
  );

const entryFile = (entry: FileSystemFileEntry) =>
  new Promise<File>((resolve, reject) => entry.file(resolve, reject));

/** Files first, then folders, each by name as people count: 2 before 10. */
export const byName = (
  a: Pick<FileSystemEntry, "name" | "isFile">,
  b: Pick<FileSystemEntry, "name" | "isFile">,
) =>
  Number(b.isFile) - Number(a.isFile) ||
  a.name.localeCompare(b.name, undefined, { numeric: true });

/** Counts what a drop walks so a huge tree stops early. */
interface Budget {
  visited: number;
  files: number;
}

const collectEntry = async (
  entry: FileSystemEntry,
  parents: string[],
  budget: Budget,
): Promise<PendingUpload[]> => {
  if (ALWAYS_IGNORED.has(entry.name)) return [];
  budget.visited += 1;
  if (budget.visited > MAX_VISITED) throw new TooManyFilesError();
  if (entry.isFile) {
    budget.files += 1;
    if (budget.files > MAX_IMPORTED_FILES) throw new TooManyFilesError();
    const file = await entryFile(entry as FileSystemFileEntry);
    return [{ segments: [...parents, entry.name], file }];
  }
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  const children: FileSystemEntry[] = [];
  for (
    let batch = await readEntries(reader);
    batch.length;
    batch = await readEntries(reader)
  ) {
    children.push(...batch);
  }
  // Read in the order the disk keeps them, which looks like no order at all.
  children.sort(byName);
  const nested = await Promise.all(
    children.map((child) =>
      collectEntry(child, [...parents, entry.name], budget),
    ),
  );
  return nested.flat();
};

/**
 * Flattens dropped files and folders into relative paths. The drop can only be
 * read while its event is handled, so call this right away.
 */
export const collectUploads = async (
  source: DataTransfer | FileList,
): Promise<PendingUpload[]> => {
  if (source instanceof FileList) {
    if (source.length > MAX_IMPORTED_FILES) throw new TooManyFilesError();
    return [...source].map((file) => ({ segments: [file.name], file }));
  }
  const entries = [...source.items]
    .map((item) => item.webkitGetAsEntry())
    .filter((entry): entry is FileSystemEntry => entry !== null);
  if (entries.length === 0) {
    if (source.files.length > MAX_IMPORTED_FILES) throw new TooManyFilesError();
    return [...source.files].map((file) => ({ segments: [file.name], file }));
  }
  const budget: Budget = { visited: 0, files: 0 };
  const nested = await Promise.all(
    entries.map((entry) => collectEntry(entry, [], budget)),
  );
  return nested.flat();
};
