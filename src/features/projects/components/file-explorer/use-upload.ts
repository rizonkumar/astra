"use client";

import { useCallback } from "react";
import { toast } from "sonner";

import type { Id } from "../../../../../convex/_generated/dataModel";
import { useAddFiles } from "../../hooks/use-add-files";
import { MAX_IMPORTED_FILES } from "../../lib/file-limits";
import { ALWAYS_IGNORED, MAX_VISITED } from "../../lib/local-folder/scan";
import { getMutationErrorMessage } from "./errors";

/** Thrown while walking a dropped tree that is far bigger than an upload. */
class TooManyFilesError extends Error {
  constructor() {
    super(`Too many files: uploads are limited to ${MAX_IMPORTED_FILES}`);
  }
}

interface PendingUpload {
  segments: string[];
  file: File;
}

const readEntries = (reader: FileSystemDirectoryReader) =>
  new Promise<FileSystemEntry[]>((resolve, reject) =>
    reader.readEntries(resolve, reject),
  );

const entryFile = (entry: FileSystemFileEntry) =>
  new Promise<File>((resolve, reject) => entry.file(resolve, reject));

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
  const nested = await Promise.all(
    children.map((child) =>
      collectEntry(child, [...parents, entry.name], budget),
    ),
  );
  return nested.flat();
};

/** Flattens dropped files and folders into relative paths. */
const collectUploads = async (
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

/** Uploads files (text → content, anything else → Convex storage) into a folder. */
export const useUpload = (projectId: Id<"projects">) => {
  const startAdding = useAddFiles(projectId);

  return useCallback(
    async (
      source: DataTransfer | FileList,
      parentId: Id<"files"> | undefined,
    ) => {
      let uploads: PendingUpload[];
      try {
        uploads = await collectUploads(source);
      } catch (error) {
        toast.error(
          error instanceof TooManyFilesError
            ? error.message
            : "Couldn't read the dropped files",
        );
        return;
      }
      if (uploads.length === 0) return;

      const { addFile } = startAdding(parentId);
      const toastId = toast.loading(
        uploads.length === 1
          ? `Uploading ${uploads[0].file.name}…`
          : `Uploading ${uploads.length} files…`,
      );
      const failures: string[] = [];
      for (const upload of uploads) {
        try {
          await addFile(upload.segments, upload.file);
        } catch (error) {
          failures.push(
            getMutationErrorMessage(
              error,
              error instanceof Error
                ? error.message
                : `Couldn't upload ${upload.file.name}`,
            ),
          );
        }
      }

      if (failures.length === 0) {
        toast.success(
          uploads.length === 1
            ? `Uploaded ${uploads[0].file.name}`
            : `Uploaded ${uploads.length} files`,
          { id: toastId },
        );
      } else {
        toast.error(
          failures.length === 1
            ? failures[0]
            : `${failures.length} uploads failed`,
          {
            id: toastId,
            description: failures.length > 1 ? failures[0] : undefined,
          },
        );
      }
    },
    [startAdding],
  );
};
