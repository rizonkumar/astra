"use client";

import { usePaginatedQuery, useMutation, useQuery } from "convex/react";
import { formatDistanceToNowStrict } from "date-fns";
import { FileXIcon, HistoryIcon, ImageIcon, RotateCcwIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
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
import { DisabledReason } from "@/components/disabled-reason";
import { EmptyState } from "@/components/empty-state";
import { ListSkeleton, TextSkeleton } from "@/components/skeletons";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import { usePeople } from "@/features/members/hooks/use-people";
import { useProjectAccess } from "@/features/members/hooks/use-project-access";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { formatSize, SOURCE_LABEL, type VersionSource } from "../lib/format";
import { VersionDiff } from "./version-diff";

const PAGE_SIZE = 20;

const relativeTime = (timestamp: number) =>
  formatDistanceToNowStrict(timestamp, { addSuffix: true });

const RowsSkeleton = () => (
  <ListSkeleton rows={6} className="px-4 py-1" label="Loading history" />
);

/** Agent versions carry the tide accent: their text was AI-authored. */
const SourceBadge = ({
  source,
  name,
}: {
  source: VersionSource;
  /** Who made it; absent: the source says it. */
  name?: string | null;
}) => (
  <span
    className={cn(
      "max-w-28 shrink-0 truncate rounded-xs border px-1 py-px font-mono text-[10px] leading-4 uppercase",
      source === "agent" ? "text-ai border-ai/40" : "text-muted-foreground",
    )}
  >
    {name ?? SOURCE_LABEL[source]}
  </span>
);

interface VersionDetailProps {
  versionId: Id<"fileVersions">;
  current: string;
  fileName: string;
  /** Restoring changes the file. */
  canEdit: boolean;
}

const VersionDetail = ({
  versionId,
  current,
  fileName,
  canEdit,
}: VersionDetailProps) => {
  const version = useQuery(api.history.getVersion, { versionId });
  const restoreVersion = useMutation(api.history.restoreVersion);
  const [isRestoring, setIsRestoring] = useState(false);

  if (version === undefined) {
    return <TextSkeleton lines={6} className="border-t p-4" />;
  }

  const isCurrent = version.content === current;
  const restore = async () => {
    setIsRestoring(true);
    try {
      await restoreVersion({ versionId });
      toast.success(
        `Restored ${fileName} to ${relativeTime(version.createdAt)}`,
      );
    } catch {
      toast.error("Couldn't restore this version", {
        description: "The file is unchanged. Check your connection and retry.",
        action: { label: "Retry", onClick: () => void restore() },
      });
    } finally {
      setIsRestoring(false);
    }
  };

  return (
    <section
      aria-label="Selected version"
      className="flex min-h-0 flex-1 flex-col"
    >
      <div className="flex h-9 shrink-0 items-center gap-2 border-y px-3 pointer-coarse:h-12 pointer-coarse:pr-1">
        <span className="text-muted-foreground min-w-0 flex-1 truncate text-xs">
          {new Date(version.createdAt).toLocaleString()}
        </span>
        {canEdit && (
          <AlertDialog>
            <DisabledReason
              reason={isCurrent && "This version matches the current text"}
            >
              <AlertDialogTrigger asChild>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={isCurrent || isRestoring}
                >
                  {isRestoring ? (
                    <Spinner className="size-3.5" />
                  ) : (
                    <RotateCcwIcon className="size-3.5" />
                  )}
                  {isRestoring ? "Restoring…" : "Restore"}
                </Button>
              </AlertDialogTrigger>
            </DisabledReason>
            <AlertDialogContent className="sm:max-w-md">
              <AlertDialogHeader>
                <AlertDialogTitle>Restore this version?</AlertDialogTitle>
                <AlertDialogDescription>
                  {fileName} goes back to how it was{" "}
                  {relativeTime(version.createdAt)}. The current text is saved
                  to history first, so you can undo this.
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
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {isCurrent ? (
          <p className="text-muted-foreground p-3 text-[13px]">
            This is the file as it is now.
          </p>
        ) : (
          <VersionDiff before={version.content} after={current} />
        )}
      </div>
    </section>
  );
};

interface FileHistoryPanelProps {
  projectId: Id<"projects">;
  fileId: Id<"files"> | null;
}

/** The panel's title bar, the same in every state. */
const WithHeader = ({
  fileName,
  children,
}: {
  fileName?: string;
  children: ReactNode;
}) => (
  <div className="flex h-full min-h-0 flex-col">
    <header className="flex h-9 shrink-0 items-center gap-2 border-b px-3">
      <h2 className="label-micro shrink-0">File history</h2>
      {fileName && (
        <span className="min-w-0 truncate font-mono text-xs" title={fileName}>
          {fileName}
        </span>
      )}
    </header>
    {children}
  </div>
);

/**
 * Saved versions of one file, newest first. Selecting a version shows what
 * changed since then and offers a restore.
 */
export const FileHistoryPanel = ({
  projectId,
  fileId,
}: FileHistoryPanelProps) => {
  const file = useQuery(api.files.getFile, fileId ? { id: fileId } : "skip");
  const { canEdit } = useProjectAccess(projectId);
  const { nameOf } = usePeople(projectId);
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
      <WithHeader>
        <EmptyState icon={HistoryIcon} title="No file open">
          Open a file to see its saved versions.
        </EmptyState>
      </WithHeader>
    );
  }
  if (file === undefined || status === "LoadingFirstPage") {
    return (
      <WithHeader>
        <RowsSkeleton />
      </WithHeader>
    );
  }
  if (file === null || file.projectId !== projectId) {
    return (
      <WithHeader>
        <EmptyState icon={FileXIcon} title="File not found">
          It was deleted or moved out of this project.
        </EmptyState>
      </WithHeader>
    );
  }
  if (file.storageId) {
    return (
      <WithHeader fileName={file.name}>
        <EmptyState icon={ImageIcon} title="No history">
          Binary files aren&apos;t versioned.
        </EmptyState>
      </WithHeader>
    );
  }

  const selectedId =
    selected?.fileId === fileId ? selected.versionId : undefined;

  return (
    <WithHeader fileName={file.name}>
      {results.length === 0 ? (
        <EmptyState icon={HistoryIcon} title="No versions yet">
          A version is saved as you and the agent edit this file.
        </EmptyState>
      ) : (
        <ul
          aria-label="Versions"
          className={cn(
            "flex shrink-0 flex-col gap-px overflow-y-auto px-2 py-1",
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
                  <SourceBadge
                    source={version.source}
                    name={
                      version.source === "user"
                        ? (nameOf(version.userId) ?? "Someone")
                        : null
                    }
                  />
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
                {status === "LoadingMore" && <Spinner className="size-3.5" />}
                Load older versions
              </Button>
            </li>
          ) : null}
        </ul>
      )}

      {selectedId ? (
        <VersionDetail
          canEdit={canEdit}
          key={selectedId}
          versionId={selectedId}
          current={file.content ?? ""}
          fileName={file.name}
        />
      ) : null}
    </WithHeader>
  );
};
