"use client";

import { useMutation, useQuery } from "convex/react";
import { CheckIcon, ChevronDownIcon, Undo2Icon, XIcon } from "lucide-react";
import type { FunctionReturnType } from "convex/server";
import dynamic from "next/dynamic";
import { memo, type ReactNode, useMemo, useState } from "react";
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
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  HunkCounts,
  totalHunks,
} from "@/features/conversations/components/changed-files";
import { useShared } from "@/hooks/use-shared";
import { useStableCallback } from "@/hooks/use-stable-callback";
import { cn } from "@/lib/utils";
import { useProjectAccess } from "@/features/members/hooks/use-project-access";
import { errorText } from "@/lib/error-text";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { useOpenInEditor } from "../hooks/use-open-in-editor";
import { useRevertToast } from "../hooks/use-revert-toast";
import { TooLargeToUndo } from "./too-large-to-undo";
import { stepIndex } from "../lib/diff-nav";
import type { ReviewRun } from "../lib/review-run";
import { useViewedFiles } from "../store/use-viewed-files";
import { ReviewCommentsBar } from "./review-comments";
import { ViewedMark, ViewedProgress } from "./viewed-files";

const DiffView = dynamic(
  () => import("./diff-view").then((module) => module.DiffView),
  {
    loading: () => (
      <div className="flex flex-col gap-2 p-3" aria-hidden>
        <Skeleton className="h-3 w-1/2" />
        <Skeleton className="h-3 w-4/5" />
      </div>
    ),
  },
);

type ChangedRunFile = NonNullable<
  FunctionReturnType<typeof api.checkpoints.listByMessage>
>["files"][number];

const KIND = {
  added: { letter: "A", label: "Added", className: "text-diff-add" },
  modified: { letter: "M", label: "Modified", className: "text-warning" },
  deleted: { letter: "D", label: "Deleted", className: "text-destructive" },
} as const;

const STATUS_LABEL = { accepted: "Kept", reverted: "Reverted" } as const;

interface FileActionsProps {
  file: ChangedRunFile;
  running: boolean;
  onRevert: (file: ChangedRunFile) => void;
  onKeep: (file: ChangedRunFile) => void;
}

/** Memoized: two tooltips a row add up when a run changed 100 files. */
const FileActions = memo(function FileActions({
  file,
  running,
  onRevert,
  onKeep,
}: FileActionsProps) {
  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={`Revert ${file.path}`}
            disabled={running}
            onClick={() => onRevert(file)}
          >
            <Undo2Icon />
          </Button>
        </TooltipTrigger>
        <TooltipContent>Revert</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={`Keep ${file.path}`}
            onClick={() => onKeep(file)}
          >
            <CheckIcon />
          </Button>
        </TooltipTrigger>
        <TooltipContent>Keep</TooltipContent>
      </Tooltip>
    </>
  );
});

interface ChangesPanelProps {
  projectId: Id<"projects">;
  conversationId: Id<"conversations">;
  runs: ReviewRun[] | undefined;
  runId: Id<"messages"> | null;
  onRunChange: (runId: Id<"messages">) => void;
  /** Shows a close button and the "Changes" label (standalone use). */
  onClose?: () => void;
  /** The file shown first, when the reader asked for one. */
  initialFileId?: Id<"checkpoints">;
  /** After a file was opened in the Editor. */
  onOpenedInEditor?: () => void;
}

/**
 * Review of the files one agent run changed: pick a file to see its diff,
 * keep or revert it, or keep / revert the whole run.
 */
export const ChangesPanel = ({
  projectId,
  conversationId,
  runs,
  runId,
  onRunChange,
  onClose,
  initialFileId,
  onOpenedInEditor,
}: ChangesPanelProps) => {
  const selectedRun = runId ?? runs?.[0]?.messageId ?? null;
  const changes = useShared(
    useQuery(
      api.checkpoints.listByMessage,
      selectedRun ? { messageId: selectedRun } : "skip",
    ),
  );
  const [selectedFile, setSelectedFile] = useState<Id<"checkpoints"> | null>(
    initialFileId ?? null,
  );
  const [confirmRevertAll, setConfirmRevertAll] = useState(false);
  const canUndoRevert = useQuery(
    api.checkpoints.canUndoRevertRun,
    confirmRevertAll && selectedRun ? { messageId: selectedRun } : "skip",
  );

  const revertFile = useMutation(api.checkpoints.revertFile);
  const acceptFile = useMutation(api.checkpoints.acceptFile);
  const revertRun = useMutation(api.checkpoints.revertRun);
  const acceptRun = useMutation(api.checkpoints.acceptRun);
  const openInEditor = useOpenInEditor();
  const showReverted = useRevertToast();
  const { canEdit } = useProjectAccess(projectId);

  const files = useMemo(() => changes?.files ?? [], [changes]);
  const activeFile =
    files.find((file) => file._id === selectedFile) ?? files[0] ?? null;
  const pending = files.filter((file) => file.status === "pending").length;
  const hunkTotals = useMemo(() => {
    const all = totalHunks(files);
    return {
      pending: totalHunks(files.filter((file) => file.status === "pending"))
        .pending,
      kept: all.kept,
      undone: all.undone,
    };
  }, [files]);
  const reviewed = useMemo(
    () => files.map(({ _id, version }) => ({ key: _id, version })),
    [files],
  );
  const viewed = useViewedFiles(conversationId, reviewed);
  const running = changes?.running ?? false;
  const activeIndex = activeFile ? files.indexOf(activeFile) : -1;
  const stepFile = (direction: 1 | -1) => {
    const next = stepIndex(activeIndex, files.length, direction);
    if (next !== null) setSelectedFile(files[next]._id);
  };

  const run = (action: Promise<unknown>) =>
    action.catch((error: unknown) => toast.error(errorText(error)));

  const revertOne = useStableCallback(
    ({ _id, path }: ChangedRunFile) =>
      void run(
        revertFile({ checkpointId: _id }).then((result) =>
          showReverted(result, `Reverted ${path}`),
        ),
      ),
  );
  const keepOne = useStableCallback(
    ({ _id }: ChangedRunFile) => void run(acceptFile({ checkpointId: _id })),
  );

  let content: ReactNode = null;
  if (runs === undefined || (selectedRun && changes === undefined)) {
    content = (
      <div className="flex flex-col gap-2 p-3" aria-hidden>
        <Skeleton className="h-3.5 w-3/4" />
        <Skeleton className="h-3.5 w-2/3" />
      </div>
    );
  } else if (files.length === 0) {
    content = (
      <div className="flex flex-col gap-1.5 p-4">
        <p className="font-display text-[15px] font-semibold tracking-[-0.02em]">
          No changes to review
        </p>
        <p className="text-muted-foreground text-[13px]">
          Files the agent creates, edits or deletes in this thread show up here
          as diffs you can keep or revert.
        </p>
      </div>
    );
  } else {
    content = (
      <>
        {running && (
          <p className="text-muted-foreground border-b px-3 py-1.5 text-xs">
            The agent is still working; reverting unlocks when it finishes.
          </p>
        )}
        <ViewedProgress count={viewed.count} total={files.length} />
        <ul
          aria-label="Changed files"
          className="max-h-[40%] shrink-0 overflow-y-auto border-b py-1"
        >
          {files.map((file, index) => {
            const kind = KIND[file.kind];
            const isViewed = viewed.isViewed(reviewed[index]);
            const active = file._id === activeFile?._id;
            return (
              <li
                key={file._id}
                className={cn(
                  "group/file relative mx-1 flex min-h-7 items-center gap-1 rounded-md pr-1 pl-2 pointer-coarse:min-h-10",
                  active ? "bg-muted" : "hover:bg-muted/60",
                )}
              >
                <button
                  type="button"
                  aria-current={active ? "true" : undefined}
                  onClick={() => setSelectedFile(file._id)}
                  className="focus-visible:outline-ring flex min-w-0 flex-1 items-center gap-2 self-stretch rounded-xs text-left focus-visible:outline-2 focus-visible:-outline-offset-2"
                >
                  <span
                    className={cn(
                      "w-3 shrink-0 font-mono text-[11px] font-medium",
                      kind.className,
                    )}
                    title={kind.label}
                  >
                    {kind.letter}
                    <span className="sr-only">{kind.label}</span>
                  </span>
                  <span
                    className={cn(
                      "min-w-0 flex-1 truncate font-mono text-xs",
                      isViewed && "text-muted-foreground",
                      file.status === "reverted" &&
                        "text-muted-foreground line-through",
                    )}
                    title={file.path}
                  >
                    {file.path}
                  </span>
                  {isViewed && <ViewedMark />}
                  {file.status !== "pending" ? (
                    <span className="text-muted-foreground shrink-0 text-[11px]">
                      {STATUS_LABEL[file.status]}
                    </span>
                  ) : (
                    file.hunks.pending !== null && (
                      <span
                        className={cn(
                          "text-faint-foreground shrink-0 text-[11px] tabular-nums",
                          canEdit &&
                            "pointer-fine:lg:group-hover/file:opacity-0 pointer-fine:lg:group-has-[:focus-visible]/file:opacity-0",
                        )}
                        title={`${file.hunks.pending} to review, ${file.hunks.kept} kept, ${file.hunks.undone} undone`}
                      >
                        {file.hunks.pending}
                        <span className="max-sm:hidden">
                          {" "}
                          {file.hunks.pending === 1 ? "change" : "changes"}
                        </span>
                      </span>
                    )
                  )}
                </button>
                {canEdit && file.status === "pending" && (
                  <span className="flex shrink-0 items-center pointer-fine:lg:absolute pointer-fine:lg:right-1 pointer-fine:lg:opacity-0 pointer-fine:lg:group-hover/file:opacity-100 pointer-fine:lg:group-has-[:focus-visible]/file:opacity-100">
                    <FileActions
                      file={file}
                      running={running}
                      onRevert={revertOne}
                      onKeep={keepOne}
                    />
                  </span>
                )}
              </li>
            );
          })}
        </ul>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {activeFile && (
            <DiffView
              key={activeFile._id}
              checkpointId={activeFile._id}
              readOnly={!canEdit}
              commentsFor={canEdit ? conversationId : null}
              onOpenInEditor={() =>
                void openInEditor(
                  projectId,
                  activeFile.path,
                  conversationId,
                ).then(onOpenedInEditor)
              }
              keyboard
              fileNav={{
                index: activeIndex,
                count: files.length,
                onStep: stepFile,
              }}
              viewed={{
                on: viewed.isViewed(reviewed[activeIndex]),
                onToggle: () => viewed.toggle(reviewed[activeIndex]),
              }}
            />
          )}
        </div>
      </>
    );
  }
  return (
    <section
      aria-label="Changes"
      className="bg-sidebar flex h-full min-h-0 w-full flex-col"
    >
      <header
        className={cn(
          "flex h-10 shrink-0 items-center gap-2 border-b px-3",
          !onClose &&
            files.length === 0 &&
            (runs?.length ?? 0) <= 1 &&
            "hidden",
        )}
      >
        {onClose ? (
          <h2 className="label-micro">Changes</h2>
        ) : (
          <h2
            className={cn(
              "text-muted-foreground min-w-0 truncate text-[12px]",
              // The run picker beside it says the same.
              (runs?.length ?? 0) > 1 && "max-sm:sr-only",
            )}
          >
            {files.length} {files.length === 1 ? "file" : "files"} changed
            <HunkCounts {...hunkTotals} className="ml-2 max-sm:hidden" />
          </h2>
        )}
        {runs && runs.length > 1 && selectedRun && (
          <label className="relative min-w-0 sm:shrink-0">
            <span className="sr-only">Agent run</span>
            <select
              value={selectedRun}
              onChange={(event) =>
                onRunChange(event.target.value as Id<"messages">)
              }
              className="border-input bg-muted/40 hover:border-muted-foreground/40 focus-visible:outline-ring h-7 w-full max-w-44 appearance-none truncate rounded-sm border pr-6 pl-2 text-xs transition-colors duration-(--duration-fast) focus-visible:outline-2 focus-visible:-outline-offset-1 pointer-coarse:h-9"
            >
              {runs.map((item, index) => (
                <option key={item.messageId} value={item.messageId}>
                  {index === 0 ? "Latest run" : `Run ${runs.length - index}`} ·{" "}
                  {item.files} {item.files === 1 ? "file" : "files"}
                </option>
              ))}
            </select>
            <ChevronDownIcon
              aria-hidden
              className="text-muted-foreground pointer-events-none absolute top-1/2 right-1.5 size-3.5 -translate-y-1/2 stroke-[1.5]"
            />
          </label>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {canEdit && pending > 0 && (
            <>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={running}
                onClick={() => setConfirmRevertAll(true)}
              >
                <Undo2Icon className="size-3.5" />
                Revert all
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="xs"
                onClick={() =>
                  selectedRun &&
                  void run(
                    acceptRun({ messageId: selectedRun }).then(() =>
                      toast.success("Kept all changes"),
                    ),
                  )
                }
              >
                <CheckIcon className="size-3.5" />
                Keep all
              </Button>
            </>
          )}
          {onClose && (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Close changes"
              onClick={onClose}
            >
              <XIcon />
            </Button>
          )}
        </div>
      </header>

      {content}

      {canEdit && (
        <ReviewCommentsBar
          key={conversationId}
          threadId={conversationId}
          running={running}
        />
      )}

      <AlertDialog open={confirmRevertAll} onOpenChange={setConfirmRevertAll}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Revert all changes from this run?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Changes still waiting for review in {pending}{" "}
              {pending === 1 ? "file" : "files"} are undone. Changes you already
              kept, and your own edits, stay. Files the agent created move to
              Recently deleted.
              {canUndoRevert === false && <TooLargeToUndo />}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={canUndoRevert === undefined}
              onClick={() =>
                selectedRun &&
                void run(
                  revertRun({ messageId: selectedRun }).then((result) =>
                    showReverted(result, "Reverted the run"),
                  ),
                )
              }
            >
              Revert all
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
};
