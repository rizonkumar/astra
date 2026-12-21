"use client";

import { DownloadIcon, FileQuestionIcon } from "lucide-react";
import Image from "next/image";

import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useFileUrl } from "@/features/projects/hooks/use-files";

import type { Doc } from "../../../../convex/_generated/dataModel";

const IMAGE_EXTENSIONS = new Set([
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "avif",
  "bmp",
  "ico",
  "svg",
]);

const isImage = (name: string) =>
  IMAGE_EXTENSIONS.has(name.split(".").pop()?.toLowerCase() ?? "");

export const BinaryFileView = ({ file }: { file: Doc<"files"> }) => {
  const url = useFileUrl(file._id);

  if (url === undefined) {
    return <Skeleton className="m-6 h-48 w-72" />;
  }

  if (url && isImage(file.name)) {
    return (
      <figure className="flex size-full flex-col items-center justify-center gap-3 overflow-auto p-6">
        <div className="relative h-full max-h-[70vh] w-full max-w-3xl bg-[repeating-conic-gradient(var(--muted)_0_25%,transparent_0_50%)] bg-size-[16px_16px]">
          <Image
            src={url}
            alt={file.name}
            fill
            unoptimized
            sizes="(min-width: 768px) 48rem, 100vw"
            className="object-contain"
          />
        </div>
        <figcaption className="text-muted-foreground font-mono text-xs">
          {file.name}
        </figcaption>
      </figure>
    );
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
      <span className="font-mono text-xs break-all">{file.name}</span>{" "}
      can&apos;t be shown as text. Download it to open it on your computer.
    </EmptyState>
  );
};
