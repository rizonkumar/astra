"use client";

import { useQuery } from "convex/react";
import { DownloadIcon, FileQuestionIcon } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatBytes } from "@/features/conversations/lib/binary-files";
import { ImageView } from "@/features/file-view/components/image-view";
import { StoredTable } from "@/features/file-view/components/stored-table";
import { isImageFile, isTableFile } from "@/features/file-view/lib/kinds";
import { useFilePath, useFileUrl } from "@/features/projects/hooks/use-files";

import { api } from "../../../../convex/_generated/api";
import type { Doc } from "../../../../convex/_generated/dataModel";

/** The file's size in bytes; null while unknown. */
const useFileSize = ({ _id, projectId }: Doc<"files">) => {
  const path = useFilePath(_id)
    ?.map(({ name }) => name)
    .join("/");
  const info = useQuery(
    api.files.contextFileInfo,
    path ? { projectId, paths: [path] } : "skip",
  )?.[0];
  return info?.binary ? info.size : null;
};

/** A file kept in storage: a picture, a large table, or only a download. */
export const BinaryFileView = ({ file }: { file: Doc<"files"> }) => {
  const url = useFileUrl(file._id);
  const bytes = useFileSize(file);

  if (url === undefined) {
    return (
      <div role="status" aria-busy="true" aria-label="Loading file">
        <Skeleton className="m-6 h-48 w-72 max-w-[calc(100%-3rem)]" />
      </div>
    );
  }
  if (url && isImageFile(file.name)) {
    return (
      <ImageView
        key={file._id}
        src={url}
        name={file.name}
        bytes={bytes}
        downloadUrl={url}
      />
    );
  }
  if (url && isTableFile(file.name)) {
    return <StoredTable key={url} url={url} name={file.name} />;
  }

  return (
    <EmptyState
      icon={FileQuestionIcon}
      title="Binary file"
      className="size-full"
      action={
        url && (
          <Button variant="outline" size="sm" asChild>
            <a href={url} download={file.name} target="_blank" rel="noreferrer">
              <DownloadIcon />
              Download
            </a>
          </Button>
        )
      }
    >
      <span className="font-mono text-xs break-all">{file.name}</span>
      {bytes !== null && ` (${formatBytes(bytes)})`} can&apos;t be shown as
      text. Download it to open it on your computer.
    </EmptyState>
  );
};
