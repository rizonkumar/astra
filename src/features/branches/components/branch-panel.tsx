"use client";

import { useMutation, useQuery } from "convex/react";
import {
  CheckIcon,
  EllipsisIcon,
  GitBranchIcon,
  GitMergeIcon,
  GitPullRequestArrowIcon,
  TriangleAlertIcon,
  Undo2Icon,
} from "lucide-react";
import dynamic from "next/dynamic";
import { type ReactNode, useMemo, useState } from "react";
import { toast } from "sonner";

import { useRevertToast } from "@/features/agent/hooks/use-revert-toast";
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
import { Spinner } from "@/components/ui/spinner";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { ReviewCommentsBar } from "@/features/agent/components/review-comments";
import {
  ViewedMark,
  ViewedProgress,
} from "@/features/agent/components/viewed-files";
import { stepIndex } from "@/features/agent/lib/diff-nav";
import {
  useViewedFiles,
  type ReviewedFile,
} from "@/features/agent/store/use-viewed-files";
import { cn } from "@/lib/utils";
import { useProjectAccess } from "@/features/members/hooks/use-project-access";

import { api } from "../../../../convex/_generated/api";
import type { Doc, Id } from "../../../../convex/_generated/dataModel";
import { branchErrorText, useBranchActions } from "../hooks/use-branch-actions";
import { NOT_ON_GITHUB } from "../lib/constants";
import { ConflictDialog, type MergedFile } from "./conflict-dialog";
import { PullFeedbackSection } from "./pull-feedback-section";
import { PullRequestLink } from "./pull-request-link";

const BranchDiffView = dynamic(
  () =>
    import("@/features/agent/components/diff-view").then(
      (module) => module.BranchDiffView,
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

const KIND = {
  added: { letter: "A", label: "Added", className: "text-diff-add" },
  modified: { letter: "M", label: "Modified", className: "text-warning" },
  deleted: { letter: "D", label: "Deleted", className: "text-destructive" },
} as const;

/** Names the file a conflict's buttons are about; ids can't have spaces. */
const conflictId = (path: string) => `conflict-${encodeURIComponent(path)}`;

const toReviewed = (file: { path: string; version: string }): ReviewedFile => ({
  key: file.path,
  version: file.version,
});

/**
 * Review for a branch thread: the branch's diff against main file by file,
 * with per-change Undo / Keep, conflicts with main and the actions that end
 * the branch (merge, pull request, discard).
 */
export const BranchPanel = ({
  project,
  branchId,
  onOpenInEditor,
}: {
  project: Doc<"projects">;
  branchId: Id<"branches">;
  onOpenInEditor?: (path: string) => void;
}) => {
  const data = useQuery(api.branches.changes, { branchId });
  const resolve = useMutation(api.branches.resolve);
  const resolveMerged = useMutation(api.branches.resolveMerged);
  const undoFile = useMutation(api.branches.undoFile);
  const showReverted = useRevertToast();
  const keepFile = useMutation(api.branches.keepFile);
  const [selected, setSelected] = useState<string | null>(null);
  const [comparing, setComparing] = useState<string | null>(null);
  const [resolving, setResolving] = useState(false);
  const [fileBusy, setFileBusy] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const { canEdit, isOwner } = useProjectAccess(project._id);
  const viewed = useViewedFiles(
    branchId,
    useMemo(() => (data?.files ?? []).map(toReviewed), [data]),
  );
  const actions = useBranchActions(branchId, {
    onConflicts: (conflicts) => {
      toast.error(conflicts.message);
      setSelected(conflicts.paths[0] ?? null);
    },
  });

  if (data === undefined) {
    return (
      <div className="flex flex-col gap-2 p-3" aria-hidden>
        <Skeleton className="h-4 w-1/2" />
        <Skeleton className="h-3.5 w-3/4" />
        <Skeleton className="h-3.5 w-2/3" />
      </div>
    );
  }
  if (data === null) {
    return (
      <p className="text-muted-foreground p-4 text-[13px]">
        This branch no longer exists.
      </p>
    );
  }

  const { branch, files, running } = data;
  const open = branch.status === "open";
  const conflicts = files.filter((file) => file.conflict);
  const active =
    files.find((file) => file.path === selected) ?? files[0] ?? null;
  const onGithub = Boolean(project.git);

  const take = (path: string, side: "branch" | "main") => {
    setResolving(true);
    resolve({ branchId, path, take: side })
      .then(() => {
        setComparing(null);
        toast.success(
          side === "branch"
            ? `Kept the branch's ${path}`
            : `Took main's ${path}`,
        );
      })
      .catch((error: unknown) => toast.error(branchErrorText(error)))
      .finally(() => setResolving(false));
  };

  const saveMerged = (file: MergedFile) => {
    setResolving(true);
    resolveMerged({ branchId, ...file })
      .then(() => {
        setComparing(null);
        toast.success(`Merged ${file.path}`);
      })
      .catch((error: unknown) => toast.error(branchErrorText(error)))
      .finally(() => setResolving(false));
  };

  // One Undo/Keep at a time, so a double click can't send it twice.
  const fileAction = (start: () => Promise<unknown>) => {
    if (fileBusy) return Promise.resolve();
    setFileBusy(true);
    return start()
      .catch((error: unknown) => toast.error(branchErrorText(error)))
      .finally(() => setFileBusy(false));
  };

  let mergeTooltip = "Apply the branch's changes to main";
  if (running) mergeTooltip = "Wait for the agent to finish";
  else if (conflicts.length > 0) mergeTooltip = "Resolve the conflicts first";
  else if (files.length === 0) mergeTooltip = "Nothing to merge yet";

  let content: ReactNode = null;
  if (!open) {
    content = (
      <div className="flex flex-col gap-1.5 p-4">
        <p className="font-display text-[15px] font-semibold tracking-[-0.02em]">
          {branch.status === "merged" ? "Merged into main" : "Branch discarded"}
        </p>
        <p className="text-muted-foreground text-[13px]">
          {branch.status === "merged"
            ? "Its changes are in the main files now."
            : "Its changes were thrown away; main was never touched."}{" "}
          Send a message in this thread to start the branch again from main.
        </p>
      </div>
    );
  } else if (files.length === 0) {
    content = (
      <div className="flex flex-col gap-1.5 p-4">
        <p className="font-display text-[15px] font-semibold tracking-[-0.02em]">
          No changes on this branch yet
        </p>
        <p className="text-muted-foreground text-[13px]">
          Files the agent creates, edits or deletes in this thread land on{" "}
          <span className="font-mono text-[12px]">{branch.name}</span>, not on
          main. They show up here as a diff you can review and merge.
        </p>
      </div>
    );
  } else {
    content = (
      <>
        {conflicts.length > 0 && (
          <section aria-label="Conflicts" className="border-b px-3 py-2">
            <h3 className="text-warning flex items-center gap-1.5 text-[12.5px] font-medium">
              <TriangleAlertIcon aria-hidden className="size-3.5" />
              {conflicts.length}{" "}
              {conflicts.length === 1 ? "file was" : "files were"} also changed
              on main
            </h3>
            <ul className="mt-1.5 flex flex-col gap-0.5">
              {conflicts.map((file) => (
                <li
                  key={file.path}
                  className="flex min-h-7 items-center gap-1 pointer-coarse:min-h-10"
                >
                  <span
                    id={conflictId(file.path)}
                    className="min-w-0 flex-1 truncate font-mono text-xs"
                    title={file.path}
                  >
                    {file.path}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    className="pointer-coarse:h-10"
                    aria-describedby={conflictId(file.path)}
                    onClick={() => setComparing(file.path)}
                  >
                    {canEdit ? "Merge" : "Compare"}
                  </Button>
                  {canEdit && (
                    <>
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        className="pointer-coarse:h-10"
                        disabled={resolving || running}
                        aria-describedby={conflictId(file.path)}
                        onClick={() => take(file.path, "main")}
                      >
                        Take main
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        size="xs"
                        className="pointer-coarse:h-10"
                        disabled={resolving || running}
                        aria-describedby={conflictId(file.path)}
                        onClick={() => take(file.path, "branch")}
                      >
                        Take branch
                      </Button>
                    </>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}
        <ViewedProgress count={viewed.count} total={files.length} />
        <ul
          aria-label="Changed files"
          className="max-h-[40%] shrink-0 overflow-y-auto border-b py-1"
        >
          {files.map((file) => {
            const kind = KIND[file.kind];
            const isActive = file.path === active?.path;
            const isViewed = viewed.isViewed(toReviewed(file));
            return (
              <li
                key={file.path}
                className={cn(
                  "group/file relative mx-1 flex min-h-7 items-center gap-1 rounded-md pr-1 pl-2 pointer-coarse:min-h-10",
                  isActive ? "bg-muted" : "hover:bg-muted/60",
                )}
              >
                <button
                  type="button"
                  aria-current={isActive ? "true" : undefined}
                  onClick={() => setSelected(file.path)}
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
                    )}
                    title={file.path}
                  >
                    {file.path}
                  </span>
                  {isViewed && <ViewedMark />}
                  {file.conflict && (
                    <span className="text-warning shrink-0 text-[11px]">
                      Conflict
                    </span>
                  )}
                  {file.added !== null && (
                    <span
                      className={cn(
                        "shrink-0 font-mono text-[11px] tabular-nums",
                        canEdit &&
                          "pointer-fine:lg:group-hover/file:opacity-0 pointer-fine:lg:group-has-[:focus-visible]/file:opacity-0",
                      )}
                    >
                      <span className="text-diff-add">+{file.added}</span>{" "}
                      <span className="text-diff-del">−{file.removed}</span>
                    </span>
                  )}
                </button>
                {canEdit && (
                  <span className="flex shrink-0 items-center pointer-fine:lg:absolute pointer-fine:lg:right-1 pointer-fine:lg:opacity-0 pointer-fine:lg:group-hover/file:opacity-100 pointer-fine:lg:group-has-[:focus-visible]/file:opacity-100">
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          aria-label={`Undo ${file.path} on the branch`}
                          disabled={running || fileBusy}
                          onClick={() =>
                            void fileAction(() =>
                              undoFile({ branchId, path: file.path }).then(
                                (result) =>
                                  showReverted(result, `Undid ${file.path}`),
                              ),
                            )
                          }
                        >
                          <Undo2Icon />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>Undo (take main&apos;s)</TooltipContent>
                    </Tooltip>
                    {file.hunks.pending !== 0 && file.kind !== "deleted" && (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            aria-label={`Keep ${file.path}`}
                            disabled={fileBusy}
                            onClick={() =>
                              void fileAction(() =>
                                keepFile({ branchId, path: file.path }),
                              )
                            }
                          >
                            <CheckIcon />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>Keep all changes</TooltipContent>
                      </Tooltip>
                    )}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {active && (
            <BranchDiffView
              key={active.path}
              branchId={branchId}
              path={active.path}
              readOnly={!canEdit}
              commentsFor={canEdit ? branch.conversationId : null}
              keyboard
              fileNav={{
                index: files.indexOf(active),
                count: files.length,
                onStep: (direction) => {
                  const next = stepIndex(
                    files.indexOf(active),
                    files.length,
                    direction,
                  );
                  if (next !== null) setSelected(files[next].path);
                },
              }}
              viewed={{
                on: viewed.isViewed(toReviewed(active)),
                onToggle: () => viewed.toggle(toReviewed(active)),
              }}
              onOpenInEditor={
                onOpenInEditor && active.kind === "modified"
                  ? () => onOpenInEditor(active.path)
                  : undefined
              }
            />
          )}
        </div>
      </>
    );
  }
  return (
    <section
      aria-label={`Branch ${branch.name}`}
      className="bg-sidebar flex h-full min-h-0 w-full flex-col"
    >
      <header className="flex min-h-10 shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b px-3 py-1.5">
        <span className="flex min-w-0 flex-1 items-center gap-1.5">
          <GitBranchIcon
            aria-hidden
            className="text-muted-foreground size-3.5 shrink-0"
          />
          <span
            className="min-w-0 truncate font-mono text-[12px]"
            title={branch.name}
          >
            {branch.name}
          </span>
          {open ? (
            <span className="text-faint-foreground shrink-0 text-[11.5px] tabular-nums">
              {branch.changes} {branch.changes === 1 ? "file" : "files"}
            </span>
          ) : (
            <span className="text-muted-foreground bg-muted shrink-0 rounded-sm px-1.5 text-[11px]">
              {branch.status === "merged" ? "Merged" : "Discarded"}
            </span>
          )}
        </span>
        {branch.pr && (
          <PullRequestLink
            branchId={branchId}
            pr={branch.pr}
            refresh={isOwner}
          />
        )}
        {open && canEdit && (
          <span className="flex shrink-0 items-center gap-1">
            <Tooltip>
              <TooltipTrigger asChild>
                <span>
                  <Button
                    type="button"
                    size="xs"
                    disabled={
                      running ||
                      files.length === 0 ||
                      conflicts.length > 0 ||
                      actions.busy !== null
                    }
                    onClick={() => void actions.merge()}
                  >
                    {actions.busy === "merge" ? (
                      <Spinner className="size-3.5" />
                    ) : (
                      <GitMergeIcon className="size-3.5" />
                    )}
                    Merge to main
                  </Button>
                </span>
              </TooltipTrigger>
              <TooltipContent>{mergeTooltip}</TooltipContent>
            </Tooltip>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Branch actions"
                >
                  <EllipsisIcon />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64">
                {!isOwner ? null : onGithub ? (
                  <DropdownMenuItem
                    disabled={files.length === 0 || actions.busy !== null}
                    onSelect={() => void actions.openPullRequest()}
                  >
                    <GitPullRequestArrowIcon />
                    {branch.pr?.state === "open"
                      ? "Update pull request"
                      : "Open pull request"}
                  </DropdownMenuItem>
                ) : (
                  <p className="text-muted-foreground px-2 py-1.5 text-xs">
                    {NOT_ON_GITHUB}
                  </p>
                )}
                {isOwner && <DropdownMenuSeparator />}
                <DropdownMenuItem
                  variant="destructive"
                  disabled={running || actions.busy !== null}
                  onSelect={() => setConfirmDiscard(true)}
                >
                  <Undo2Icon />
                  Discard branch…
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </span>
        )}
      </header>

      {actions.busy === "pr" && (
        <p
          role="status"
          className="text-muted-foreground flex items-center gap-1.5 border-b px-3 py-1.5 text-xs"
        >
          <Spinner className="size-3.5" />
          Pushing {branch.name} to GitHub…
        </p>
      )}
      {open && running && (
        <p className="text-muted-foreground border-b px-3 py-1.5 text-xs">
          The agent is still working on this branch; merging unlocks when it
          finishes.
        </p>
      )}

      {open && isOwner && branch.pr?.state === "open" && (
        <PullFeedbackSection
          key={branchId}
          branchId={branchId}
          conversationId={branch.conversationId}
          running={running}
          // Pull requests from before pushes were recorded say nothing.
          unpushed={
            files.length > 0 &&
            branch.pr.pushedAt !== undefined &&
            branch.pr.pushedAt !== branch.updatedAt
          }
          updating={actions.busy === "pr"}
          onUpdate={() => void actions.openPullRequest()}
        />
      )}

      {content}

      {open && canEdit && (
        <ReviewCommentsBar
          key={branch.conversationId}
          threadId={branch.conversationId}
          running={running}
        />
      )}

      <ConflictDialog
        branchId={branchId}
        path={comparing}
        busy={resolving}
        onOpenChange={(isOpen) => !isOpen && setComparing(null)}
        onTake={take}
        onSaveMerged={saveMerged}
        readOnly={!canEdit}
      />

      <AlertDialog open={confirmDiscard} onOpenChange={setConfirmDiscard}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Discard {branch.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              The branch&apos;s changes to {branch.changes}{" "}
              {branch.changes === 1 ? "file are" : "files are"} thrown away.
              Main stays as it is, and the thread keeps its messages.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => void actions.discard()}
            >
              Discard
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
};
