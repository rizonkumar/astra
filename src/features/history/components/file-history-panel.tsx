"use client";

import { usePaginatedQuery, useMutation, useQuery } from "convex/react";
import { formatDistanceToNowStrict } from "date-fns";
import { HistoryIcon, RotateCcwIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { formatSize, SOURCE_LABEL, type VersionSource } from "../lib/format";
import { VersionDiff } from "./version-diff";

const PAGE_SIZE = 20;

const relativeTime = (timestamp: number) =>
  formatDistanceToNowStrict(timestamp, { addSuffix: true });

const EmptyState = ({ title, body }: { title: string; body: string }) => (
  <div className="flex flex-col items-center gap-1.5 px-4 py-10 text-center">
    <HistoryIcon
      className="text-muted-foreground size-5 stroke-[1.5]"
      aria-hidden
    />
    <p className="font-display text-[15px] font-semibold">{title}</p>
    <p className="text-muted-foreground text-xs leading-relaxed">{body}</p>
  </div>
);

const RowsSkeleton = () => (
  <div className="flex flex-col gap-2 p-3" aria-hidden>
    <Skeleton className="h-3 w-3/4" />
    <Skeleton className="h-3 w-2/3" />
    <Skeleton className="h-3 w-4/5" />
  </div>
);

/** Agent versions carry the tide accent: their text was AI-authored. */
const SourceBadge = ({ source }: { source: VersionSource }) => (
  <span
    className={cn(
      "rounded-xs border px-1 py-px font-mono text-[10px] leading-4 uppercase",
      source === "agent" ? "text-ai border-ai/40" : "text-muted-foreground",
    )}
  >
    {SOURCE_LABEL[source]}
  </span>
);

interface VersionDetailProps {
  versionId: Id<"fileVersions">;
  current: string;
  fileName: string;
}

const VersionDetail = ({
  versionId,
  current,
  fileName,
}: VersionDetailProps) => {
  const version = useQuery(api.history.getVersion, { versionId });
  const restoreVersion = useMutation(api.history.restoreVersion);
  const [isRestoring, setIsRestoring] = useState(false);

  if (version === undefined) return <RowsSkeleton />;

  const isCurrent = version.content === current;
  const restore = async () => {
    setIsRestoring(true);
    try {
      await restoreVersion({ versionId });
      toast.success(
        `Restored ${fileName} to ${relativeTime(version.createdAt)}`,
      );
    } catch {
      toast.error("Couldn't restore this version");
    } finally {
      setIsRestoring(false);
    }
  };

  return (
    <section
      aria-label="Selected version"
      className="flex min-h-0 flex-1 flex-col"
    >
      <div className="flex h-9 shrink-0 items-center gap-2 border-y px-3">
        <span className="text-muted-foreground min-w-0 flex-1 truncate text-xs">
          {new Date(version.createdAt).toLocaleString()}
        </span>
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={isCurrent || isRestoring}
            >
              <RotateCcwIcon className="size-3.5" />
              Restore
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent className="sm:max-w-md">
            <AlertDialogHeader>
              <AlertDialogTitle>Restore this version?</AlertDialogTitle>
              <AlertDialogDescription>
                {fileName} goes back to how it was{" "}
                {relativeTime(version.createdAt)}. The current text is saved to
                history first, so you can undo this.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={() => void restore()}>
                Restore
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <VersionDiff before={version.content} after={current} />
      </div>
    </section>
  );
};

interface FileHistoryPanelProps {
  projectId: Id<"projects">;
  fileId: Id<"files"> | null;
}

/**
 * Saved versions of one file, newest first. Selecting a version shows what
 * changed since then and offers a restore.
 */
export const FileHistoryPanel = ({
  projectId,
  fileId,
}: FileHistoryPanelProps) => {
  const file = useQuery(api.files.getFile, fileId ? { id: fileId } : "skip");
  const { results, status, loadMore } = usePaginatedQuery(
    api.history.listVersions,
    fileId ? { fileId } : "skip",
    { initialNumItems: PAGE_SIZE },
  );
  const [selected, setSelected] = useState<{
    fileId: Id<"files">;
    versionId: Id<"fileVersions">;
  } | null>(null);

  if (!fileId) {
    return (
      <EmptyState
        title="No file open"
        body="Open a file to see its saved versions."
      />
    );
  }
  if (file === undefined || status === "LoadingFirstPage") {
    return <RowsSkeleton />;
  }
  if (file === null || file.projectId !== projectId) {
    return (
      <EmptyState title="File not found" body="It may have been deleted." />
    );
  }
  if (file.storageId) {
    return (
      <EmptyState title="No history" body="Binary files aren't versioned." />
    );
  }

  const selectedId =
    selected?.fileId === fileId ? selected.versionId : undefined;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-9 shrink-0 items-center gap-2 px-3">
        <span className="label-micro">History</span>
        <span className="min-w-0 truncate font-mono text-xs" title={file.name}>
          {file.name}
        </span>
      </div>

      {results.length === 0 ? (
        <EmptyState
          title="No versions yet"
          body="Versions are saved as you and the agent edit this file."
        />
      ) : (
        <ul
          aria-label="Versions"
          className={cn(
            "flex shrink-0 flex-col gap-px overflow-y-auto border-t px-2 py-1",
            selectedId ? "max-h-[40%]" : "min-h-0 flex-1",
          )}
        >
          {results.map((version) => {
            const isSelected = version._id === selectedId;
            return (
              <li key={version._id}>
                <button
                  type="button"
                  aria-current={isSelected ? "true" : undefined}
                  onClick={() =>
                    setSelected(
                      isSelected ? null : { fileId, versionId: version._id },
                    )
                  }
                  className={cn(
                    "hover:bg-muted/60 flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-xs transition-colors duration-(--duration-fast) pointer-coarse:h-10",
                    isSelected && "bg-muted text-foreground",
                  )}
                >
                  <SourceBadge source={version.source} />
                  <time
                    dateTime={new Date(version.createdAt).toISOString()}
                    title={new Date(version.createdAt).toLocaleString()}
                    className="min-w-0 flex-1 truncate tabular-nums"
                  >
                    {relativeTime(version.createdAt)}
                  </time>
                  <span className="text-muted-foreground shrink-0 tabular-nums">
                    {formatSize(version.size)}
                  </span>
                </button>
              </li>
            );
          })}
          {status === "CanLoadMore" || status === "LoadingMore" ? (
            <li className="px-2 py-1">
              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={status === "LoadingMore"}
                onClick={() => loadMore(PAGE_SIZE)}
              >
                Load older versions
              </Button>
            </li>
          ) : null}
        </ul>
      )}

      {selectedId ? (
        <VersionDetail
          key={selectedId}
          versionId={selectedId}
          current={file.content ?? ""}
          fileName={file.name}
        />
      ) : null}
    </div>
  );
};
