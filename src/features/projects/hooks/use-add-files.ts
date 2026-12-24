import { useConvex } from "convex/react";
import { useCallback } from "react";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { validateName } from "../components/file-explorer/validate-name";
import { MAX_FILE_BYTES, MAX_TEXT_BYTES } from "../lib/file-limits";
import {
  useCreateBinaryFile,
  useCreateFile,
  useCreateFolder,
  useGenerateUploadUrl,
} from "./use-files";

const SNIFF_BYTES = 8_000;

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

/**
 * Adds files to the project (text → content, anything else → Convex storage),
 * making the folders they need. Never replaces a file: a taken name throws.
 */
export const useAddFiles = (projectId: Id<"projects">) => {
  const convex = useConvex();
  const createFile = useCreateFile();
  const createFolder = useCreateFolder();
  const createBinaryFile = useCreateBinaryFile();
  const generateUploadUrl = useGenerateUploadUrl();

  return useCallback(
    (parentId?: Id<"files">) => {
      /** Folders that weren't there before, outermost first. */
      const madeFolders: Id<"files">[] = [];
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
        if (existing) return existing._id;
        const made = await createFolder({ projectId, parentId: parent, name });
        madeFolders.push(made);
        return made;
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

      const addFile = async (segments: string[], file: File) => {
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
          return await createFile({
            projectId,
            parentId: folderId,
            name,
            content: text,
          });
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
        return await createBinaryFile({
          projectId,
          parentId: folderId,
          name,
          storageId,
        });
      };

      return { addFile, madeFolders };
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
