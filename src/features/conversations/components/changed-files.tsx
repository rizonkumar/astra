"use client";

import { useMutation, useQuery } from "convex/react";
import { ChevronDownIcon, ChevronRightIcon, Undo2Icon } from "lucide-react";
import dynamic from "next/dynamic";
import { useState } from "react";
import { toast } from "sonner";

import { FileTypeIcon } from "@/components/file-type-icon";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { errorText } from "@/lib/error-text";
import { TooLargeToUndo } from "@/features/agent/components/too-large-to-undo";
import { useRevertToast } from "@/features/agent/hooks/use-revert-toast";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { useTimeline, type ChangedFile } from "./timeline-context";

const DiffView = dynamic(
  () =>
    import("@/features/agent/components/diff-view").then(
      (module) => module.DiffView,
    ),
  {
    loading: () => (
      <div className="flex flex-col gap-2 p-3" aria-hidden>
        <Skeleton className="h-3 w-1/2" />
        <Skeleton className="h-3 w-4/5" />
      </div>
    ),
  },
);

/** Rows shown before "Show N more files". */
export const VISIBLE_FILES = 5;

const baseName = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** "+12 −3" in the diff colours; nothing when the counts are unknown. */
export const DiffStat = ({
  added,
  removed,
  className,
}: {
  added: number | null;
  removed: number | null;
  className?: string;
}) =>
  added === null || removed === null ? null : (
    <span
      className={cn("shrink-0 font-mono text-[11.5px] tabular-nums", className)}
    >
      <span className="text-diff-add">+{added}</span>{" "}
      <span className="text-diff-del">−{removed}</span>
      <span className="sr-only">
        {` (${added} lines added, ${removed} removed)`}
      </span>
    </span>
  );

/** Sum of the known line counts of a set of files. */
export const totalStats = (files: ChangedFile[]) =>
  files.reduce(
    (sum, file) => ({
      added: sum.added + (file.added ?? 0),
      removed: sum.removed + (file.removed ?? 0),
    }),
    { added: 0, removed: 0 },
  );

type Hunks = ChangedFile["hunks"];

/** Hunk review totals of a set of files (unknown pending counts as one). */
export const totalHunks = (files: { hunks: Hunks }[]) =>
  files.reduce(
    (sum, { hunks }) => ({
      pending: sum.pending + (hunks.pending ?? 1),
      kept: sum.kept + hunks.kept,
      undone: sum.undone + hunks.undone,
    }),
    { pending: 0, kept: 0, undone: 0 },
  );

/**
 * "3 to review · 2 kept · 1 undone" for per-hunk review; nothing when no
 * hunk has been looked at and nothing is pending.
 */
export const HunkCounts = ({
  pending,
  kept,
  undone,
  className,
}: {
  pending: number | null;
  kept: number;
  undone: number;
  className?: string;
}) => {
  const parts = [
    pending !== null &&
      pending > 0 &&
      `${pending} ${pending === 1 ? "change" : "changes"} to review`,
    kept > 0 && `${kept} kept`,
    undone > 0 && `${undone} undone`,
  ].filter(Boolean);
  if (parts.length === 0) return null;
  return (
    <span
      title={parts.join(" · ")}
      className={cn(
        "text-faint-foreground truncate text-[11.5px] tabular-nums",
        className,
      )}
    >
      {parts.join(" · ")}
    </span>
  );
};

/** The small inline form: "▢ notes.md +68", opening that file's diff. */
export const FileChip = ({
  file,
  onOpen,
}: {
  file: ChangedFile;
  onOpen?: () => void;
}) => (
  <button
    type="button"
    onClick={onOpen}
    disabled={!onOpen}
    title={file.path}
    className="bg-card edge-paper hover:bg-muted focus-visible:outline-ring inline-flex h-7 max-w-full min-w-0 items-center gap-1.5 rounded-md px-2 text-xs transition-colors duration-(--duration-fast) focus-visible:outline-2 disabled:cursor-default pointer-coarse:h-10"
  >
    <FileTypeIcon
      fileName={baseName(file.path)}
      className="size-3.5 shrink-0 grayscale"
    />
    <span className="truncate font-mono">{baseName(file.path)}</span>
    <DiffStat added={file.added} removed={file.removed} />
  </button>
);

const STATUS_LABEL = { accepted: "Kept", reverted: "Reverted" } as const;

const FileRow = ({ file }: { file: ChangedFile }) => {
  const [open, setOpen] = useState(false);
  const reverted = file.status === "reverted";
  const slash = file.path.lastIndexOf("/");

  return (
    <li className="border-border/70 border-t first:border-t-0">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        disabled={reverted}
        className="hover:bg-muted/50 focus-visible:outline-ring flex h-8 w-full min-w-0 items-center gap-2 px-3 text-left transition-colors duration-(--duration-fast) focus-visible:outline-2 focus-visible:-outline-offset-2 disabled:cursor-default disabled:hover:bg-transparent pointer-coarse:h-10"
      >
        <FileTypeIcon
          fileName={baseName(file.path)}
          className="size-3.5 shrink-0 grayscale"
        />
        <span
          className={cn(
            "min-w-0 flex-1 truncate font-mono text-xs",
            reverted && "text-faint-foreground line-through",
          )}
          title={file.path}
        >
          {slash > -1 && (
            <span className="text-faint-foreground">
              {file.path.slice(0, slash + 1)}
            </span>
          )}
          {file.path.slice(slash + 1)}
        </span>
        {file.status !== "pending" ? (
          <span className="text-faint-foreground shrink-0 text-[11px]">
            {STATUS_LABEL[file.status]}
          </span>
        ) : (
          (file.hunks.kept > 0 || file.hunks.undone > 0) &&
          file.hunks.pending !== null && (
            <span
              className="text-faint-foreground shrink-0 text-[11px] tabular-nums max-sm:hidden"
              title={`${file.hunks.pending} to review, ${file.hunks.kept} kept, ${file.hunks.undone} undone`}
            >
              {file.hunks.pending} left
            </span>
          )
        )}
        {!reverted && <DiffStat added={file.added} removed={file.removed} />}
        <ChevronRightIcon
          aria-hidden
          className={cn(
            "text-faint-foreground size-3.5 shrink-0 stroke-[1.5] transition-transform duration-(--duration-fast)",
            open && "rotate-90",
            reverted && "invisible",
          )}
        />
      </button>
      {open && (
        <div className="bg-background/60 max-h-80 overflow-auto border-t">
          <DiffView checkpointId={file._id} bare />
        </div>
      )}
    </li>
  );
};

/**
 * Under a turn that changed files: "Edited 3 files" with the line totals,
 * Undo (restore the project to before the run) and Review, then one row per
 * file that expands to its inline diff.
 */
export const ChangedFilesCard = ({
  messageId,
  files,
}: {
  messageId: Id<"messages">;
  files: ChangedFile[];
}) => {
  const { onReview, reviewingId, running, canEdit } = useTimeline();
  const [collapsed, setCollapsed] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [confirmUndo, setConfirmUndo] = useState(false);
  const canUndoRevert = useQuery(
    api.checkpoints.canUndoRevertRun,
    confirmUndo ? { messageId } : "skip",
  );
  const revertRun = useMutation(api.checkpoints.revertRun);
  const showReverted = useRevertToast();

  const live = files.filter((file) => file.status !== "reverted");
  const pending = files.filter((file) => file.status === "pending").length;
  const stats = totalStats(live);
  const hunks = totalHunks(files.filter((file) => file.status === "pending"));
  const resolved = totalHunks(files);
  const visible = showAll ? files : files.slice(0, VISIBLE_FILES);
  const hidden = files.length - visible.length;
  const allReverted = live.length === 0;

  const undo = () =>
    revertRun({ messageId })
      .then((result) =>
        showReverted(result, "Restored the files from before this run"),
      )
      .catch((error: unknown) => toast.error(errorText(error)));

  return (
    <section
      aria-label="Changed files"
      className="border-border bg-card/40 overflow-hidden rounded-xl border"
    >
      <header className="flex min-h-12 items-center gap-2 py-2 pr-2 pl-3">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-[13px] font-medium">
            {allReverted ? "Reverted" : "Edited"} {files.length}{" "}
            {files.length === 1 ? "file" : "files"}
          </span>
          <span className="flex min-w-0 items-baseline gap-2">
            {!allReverted && (
              <DiffStat added={stats.added} removed={stats.removed} />
            )}
            <HunkCounts
              pending={hunks.pending}
              kept={resolved.kept}
              undone={resolved.undone}
            />
          </span>
        </div>
        {pending > 0 && canEdit && (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="pointer-coarse:h-8"
            disabled={running}
            title={
              running
                ? "Undo unlocks when the agent finishes"
                : "Restore these files to how they were before this run"
            }
            onClick={() => setConfirmUndo(true)}
          >
            Undo
            <Undo2Icon className="size-3.5" />
          </Button>
        )}
        {onReview && (
          <Button
            type="button"
            variant={reviewingId === messageId ? "secondary" : "outline"}
            size="xs"
            className="pointer-coarse:h-8"
            aria-pressed={reviewingId === messageId}
            onClick={() => onReview(messageId)}
          >
            Review
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={collapsed ? "Show files" : "Hide files"}
          aria-expanded={!collapsed}
          onClick={() => setCollapsed(!collapsed)}
          className="text-muted-foreground aria-expanded:bg-transparent"
        >
          <ChevronDownIcon
            className={cn(
              "transition-transform duration-(--duration-fast)",
              collapsed && "-rotate-90",
            )}
          />
        </Button>
      </header>
      {!collapsed && (
        <>
          <ul className="border-t">
            {visible.map((file) => (
              <FileRow key={file._id} file={file} />
            ))}
          </ul>
          {hidden > 0 && (
            <button
              type="button"
              onClick={() => setShowAll(true)}
              className="text-muted-foreground hover:text-foreground hover:bg-muted/50 focus-visible:outline-ring flex h-8 w-full items-center border-t px-3 text-left text-xs transition-colors duration-(--duration-fast) focus-visible:outline-2 focus-visible:-outline-offset-2 pointer-coarse:h-10"
            >
              Show {hidden} more {hidden === 1 ? "file" : "files"}
            </button>
          )}
        </>
      )}

      <AlertDialog open={confirmUndo} onOpenChange={setConfirmUndo}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Undo this run&apos;s changes?</AlertDialogTitle>
            <AlertDialogDescription>
              Changes still waiting for review in {pending}{" "}
              {pending === 1 ? "file are" : "files are"} undone. Changes you
              already kept, and your own edits, stay. Files the agent created
              move to Recently deleted.
              {canUndoRevert === false && <TooLargeToUndo />}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={canUndoRevert === undefined}
              onClick={() => void undo()}
            >
              Undo changes
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
};
