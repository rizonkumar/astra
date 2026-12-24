"use client";

import { useCallback } from "react";
import { toast } from "sonner";

import type { Id } from "../../../../../convex/_generated/dataModel";
import { useAddFiles } from "../../hooks/use-add-files";
import {
  collectUploads,
  TooManyFilesError,
  type PendingUpload,
} from "../../lib/dropped-files";
import { getMutationErrorMessage } from "./errors";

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
            : "Couldn't read the dropped files. Try again.",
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
