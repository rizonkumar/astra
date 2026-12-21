"use client";

import { useConvex } from "convex/react";
import { useCallback } from "react";
import { toast } from "sonner";

import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import {
  useCreateBinaryFile,
  useCreateFile,
  useCreateFolder,
  useGenerateUploadUrl,
} from "../../hooks/use-files";
import {
  MAX_FILE_BYTES,
  MAX_IMPORTED_FILES,
  MAX_TEXT_BYTES,
} from "../../lib/file-limits";
import { ALWAYS_IGNORED, MAX_VISITED } from "../../lib/local-folder/scan";
import { getMutationErrorMessage } from "./errors";
import { validateName } from "./validate-name";

const SNIFF_BYTES = 8_000;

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

const decoder = new TextDecoder("utf-8", { fatal: true });

/** Returns the text if `bytes` look like UTF-8 text, otherwise null. */
const asText = (bytes: Uint8Array) => {
  if (bytes.byteLength > MAX_TEXT_BYTES) return null;
  if (bytes.subarray(0, SNIFF_BYTES).includes(0)) return null;
  try {
    return decoder.decode(bytes);
  } catch {
    return null;
  }
};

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
  const convex = useConvex();
  const createFile = useCreateFile();
  const createFolder = useCreateFolder();
  const createBinaryFile = useCreateBinaryFile();
  const generateUploadUrl = useGenerateUploadUrl();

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

      // Promises, not ids, so concurrent callers share one create per folder.
      const folderIds = new Map<string, Promise<Id<"files"> | undefined>>([
        ["", Promise.resolve(parentId)],
      ]);
      const makeFolder = async (
        segments: string[],
      ): Promise<Id<"files"> | undefined> => {
        const parent = await ensureFolder(segments.slice(0, -1));
        const name = segments[segments.length - 1];
        const siblings = await convex.query(api.files.getFolderContents, {
          projectId,
          parentId: parent,
        });
        const existing = siblings.find(
          (entry) => entry.name === name && entry.type === "folder",
        );
        return (
          existing?._id ??
          (await createFolder({ projectId, parentId: parent, name }))
        );
      };
      const ensureFolder = (
        segments: string[],
      ): Promise<Id<"files"> | undefined> => {
        const key = segments.join("/");
        let pending = folderIds.get(key);
        if (!pending) {
          pending = makeFolder(segments);
          folderIds.set(key, pending);
          // A failed create must not poison later uploads into that folder.
          pending.catch(() => folderIds.delete(key));
        }
        return pending;
      };

      const uploadOne = async ({ segments, file }: PendingUpload) => {
        if (file.size > MAX_FILE_BYTES) {
          throw new Error(`${file.name} is larger than 20 MB`);
        }
        // Check every path segment before creating any folder or file.
        for (const segment of segments) {
          const problem = validateName(segment, []);
          if (problem) throw new Error(`Can't upload ${file.name}: ${problem}`);
        }
        const folderId = await ensureFolder(segments.slice(0, -1));
        const name = segments[segments.length - 1];
        // Only small files are read into memory; larger ones go to storage.
        const text =
          file.size > MAX_TEXT_BYTES
            ? null
            : asText(new Uint8Array(await file.arrayBuffer()));

        if (text !== null) {
          await createFile({
            projectId,
            parentId: folderId,
            name,
            content: text,
          });
          return;
        }
        const uploadUrl = await generateUploadUrl({ projectId });
        const response = await fetch(uploadUrl, {
          method: "POST",
          headers: { "Content-Type": file.type || "application/octet-stream" },
          body: file,
        });
        if (!response.ok) throw new Error(`Upload of ${file.name} failed`);
        const { storageId } = (await response.json()) as {
          storageId: Id<"_storage">;
        };
        await createBinaryFile({
          projectId,
          parentId: folderId,
          name,
          storageId,
        });
      };

      const toastId = toast.loading(
        uploads.length === 1
          ? `Uploading ${uploads[0].file.name}…`
          : `Uploading ${uploads.length} files…`,
      );
      const failures: string[] = [];
      for (const upload of uploads) {
        try {
          await uploadOne(upload);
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
    [
      convex,
      projectId,
      createFile,
      createFolder,
      createBinaryFile,
      generateUploadUrl,
    ],
  );
};
