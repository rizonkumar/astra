"use client";

import { DownloadIcon, FileWarningIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

import { readStart, type FileStart } from "../lib/read-start";
import { TextTable } from "./table-view";

/** A CSV or TSV too large for the editor: a table of its first part. */
export const StoredTable = ({ url, name }: { url: string; name: string }) => {
  const [start, setStart] = useState<FileStart | "error" | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    readStart(url, controller.signal).then(setStart, () => {
      if (!controller.signal.aborted) setStart("error");
    });
    return () => controller.abort();
  }, [url]);

  const download = (
    <Button variant="ghost" size="sm" className="h-7 text-xs" asChild>
      <a href={url} download={name} target="_blank" rel="noreferrer">
        <DownloadIcon />
        Download
      </a>
    </Button>
  );
  if (start === "error") {
    return (
      <EmptyState
        icon={FileWarningIcon}
        title="Couldn't load this file"
        className="size-full"
        action={download}
      >
        Check your connection, then open the file again.
      </EmptyState>
    );
  }
  if (!start) {
    return (
      <div
        className="flex flex-col gap-3 p-4"
        role="status"
        aria-busy="true"
        aria-label="Loading table"
      >
        {[80, 72, 76, 68].map((width) => (
          <Skeleton
            key={width}
            className="h-3"
            style={{ width: `${width}%` }}
          />
        ))}
      </div>
    );
  }
  return (
    <TextTable
      text={start.text}
      name={name}
      isCut={start.isCut}
      trailing={download}
    />
  );
};
