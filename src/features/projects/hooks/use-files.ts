import { useMutation, useQuery } from "convex/react";

import { useShared } from "@/hooks/use-shared";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

export const useFiles = (projectId: Id<"projects">) =>
  useQuery(api.files.getFiles, { projectId });

export const useFile = (fileId: Id<"files"> | null) =>
  useQuery(api.files.getFile, fileId ? { id: fileId } : "skip");

export const useFileUrl = (fileId: Id<"files"> | null) =>
  useQuery(api.files.getFileUrl, fileId ? { id: fileId } : "skip");

export const useFilePath = (fileId: Id<"files"> | null) =>
  useQuery(api.files.getFilePath, fileId ? { id: fileId } : "skip");

export const useFolderContents = ({
  projectId,
  parentId,
  enabled = true,
}: {
  projectId: Id<"projects">;
  parentId?: Id<"files">;
  enabled?: boolean;
}) =>
  useShared(
    useQuery(
      api.files.getFolderContents,
      enabled ? { projectId, parentId } : "skip",
    ),
  );

/** Whether the project has no files at all; false while that isn't known. */
export const useIsEmptyProject = (projectId: Id<"projects"> | undefined) =>
  useQuery(api.files.getFolderContents, projectId ? { projectId } : "skip")
    ?.length === 0;

export const useCreateFile = () => useMutation(api.files.createFile);
export const useCreateFolder = () => useMutation(api.files.createFolder);
export const useRenameFile = () => useMutation(api.files.renameFile);
export const useMoveFile = () => useMutation(api.files.moveFile);
export const useMoveFiles = () => useMutation(api.files.moveFiles);
export const useDeleteFile = () => useMutation(api.files.deleteFile);

export const useUpdateFile = () =>
  useMutation(api.files.updateFile).withOptimisticUpdate((store, args) => {
    const file = store.getQuery(api.files.getFile, { id: args.id });
    if (file) {
      store.setQuery(
        api.files.getFile,
        { id: args.id },
        { ...file, content: args.content },
      );
    }
  });

export const useGenerateUploadUrl = () =>
  useMutation(api.files.generateUploadUrl);
export const useCreateBinaryFile = () =>
  useMutation(api.files.createBinaryFile);
