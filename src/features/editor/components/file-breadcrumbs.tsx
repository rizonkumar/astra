"use client";

import { ChevronRightIcon } from "lucide-react";
import { Fragment } from "react";

import { FileTypeIcon, FolderTypeIcon } from "@/components/file-type-icon";
import { useFilePath } from "@/features/projects/hooks/use-files";

import type { Id } from "../../../../convex/_generated/dataModel";

export const FileBreadcrumbs = ({ fileId }: { fileId: Id<"files"> }) => {
  const path = useFilePath(fileId);

  return (
    <nav
      aria-label="File path"
      className="bg-background text-muted-foreground flex h-7 shrink-0 items-center gap-1 overflow-hidden border-b px-3 font-mono text-[11.5px]"
    >
      {path?.map((segment, index) => {
        const isLast = index === path.length - 1;
        return (
          <Fragment key={segment._id}>
            <span
              aria-current={isLast ? "page" : undefined}
              className={
                isLast
                  ? "text-foreground flex min-w-0 items-center gap-1"
                  : "flex shrink-0 items-center gap-1"
              }
            >
              {isLast ? (
                <FileTypeIcon
                  fileName={segment.name}
                  className="size-3.5 shrink-0"
                />
              ) : (
                <FolderTypeIcon
                  folderName={segment.name}
                  className="size-3.5 shrink-0"
                />
              )}
              <span className="truncate">{segment.name}</span>
            </span>
            {!isLast && (
              <ChevronRightIcon aria-hidden className="size-3 shrink-0" />
            )}
          </Fragment>
        );
      })}
    </nav>
  );
};
