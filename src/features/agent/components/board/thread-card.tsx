"use client";

import {
  ArrowUpRightIcon,
  EllipsisIcon,
  FileDiffIcon,
  GitBranchIcon,
  GitMergeIcon,
  GitPullRequestArrowIcon,
  Undo2Icon,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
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
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { PullRequestLink } from "@/features/branches/components/pull-request-link";
import { useBranchActions } from "@/features/branches/hooks/use-branch-actions";
import { NOT_ON_GITHUB } from "@/features/branches/lib/constants";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import { useProjectAccess } from "@/features/members/hooks/use-project-access";
import type { Doc } from "../../../../../convex/_generated/dataModel";
import { shortRelativeTime } from "../../lib/relative-time";
import { agentHref } from "../../lib/routes";
import {
  settleOption,
  useIsUnread,
  useLiveThread,
  type BoardThread,
} from "../../lib/thread-state";
import {
  DeleteThreadDialog,
  ThreadMenuItems,
  useThreadMenuActions,
} from "../thread-actions";
import { RowTitle, titleWithDetail } from "../sidebar/primitives";
import { StateLine, StatusGlyph } from "../thread-status";

type CardRef = BoardThread & {
  archived: boolean;
  settle?: "settle" | "unsettle";
};

export const Card = ({
  thread,
  detail,
  project,
  now,
}: {
  thread: BoardThread;
  /** What tells it from another card with its title. */
  detail?: string;
  project: Doc<"projects"> | undefined;
  now: number;
}) => {
  const unread = useIsUnread(thread, null);
  const actions = useThreadMenuActions();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const live = useLiveThread(thread._id, thread.state);
  const steps = thread.state === "working" ? live?.steps : null;
  const branch = thread.branch;
  const branchOpen = branch?.status === "open";
  const ref: CardRef = {
    ...thread,
    archived: false,
    settle: settleOption(thread),
  };
  const threadItems = (kind: "dropdown" | "context") => (
    <ThreadMenuItems
      kind={kind}
      thread={ref}
      onTogglePin={() => void actions.togglePin(ref)}
      onToggleSettled={() => actions.toggleSettled(ref)}
      onCopyLink={() => void actions.copyLink(ref)}
      onToggleArchive={() => actions.toggleArchive(ref)}
      onDelete={() => setConfirmDelete(true)}
    />
  );
  const menuProps = {
    thread,
    unread,
    threadItems: threadItems("dropdown"),
  };
  return (
    <li className="group/card relative">
      <ContextMenu>
        <ContextMenuTrigger asChild>
          <Link
            href={agentHref(thread.projectId, { thread: thread._id })}
            title={titleWithDetail(thread.title, detail)}
            className="bg-card edge-paper hover:bg-muted/50 focus-visible:outline-ring relative flex min-h-24 flex-col gap-1 rounded-lg px-3 pt-2.5 pb-2.5 transition-colors duration-(--duration-fast) focus-visible:outline-2 dark:hover:bg-[color-mix(in_oklab,var(--card)_60%,var(--muted))]"
          >
            <span
              className={cn(
                "text-faint-foreground truncate text-[11.5px] leading-4",
                // Room for the ⋯ (and the PR chip) in the top-right corner.
                branch?.pr ? "pr-24 max-sm:pr-8" : "pr-8",
                "pointer-coarse:pr-12",
              )}
            >
              {project?.name ?? "Project"}
            </span>
            <span
              className={cn(
                "line-clamp-2 pr-3 text-[13.5px] leading-snug font-medium pointer-coarse:pr-10",
                unread ? "text-foreground" : "text-foreground/90",
              )}
            >
              {thread.title}
            </span>
            {/* A card names its branch anyway. */}
            {detail && detail !== branch?.name && (
              <span className="text-faint-foreground truncate text-[11.5px] leading-4">
                {detail}
              </span>
            )}
            {branch && (
              <span className="text-faint-foreground flex min-w-0 items-center gap-1 text-[11.5px] leading-4">
                <GitBranchIcon aria-hidden className="size-3 shrink-0" />
                <span className="min-w-0 truncate font-mono">
                  {branch.name}
                </span>
                {branchOpen ? (
                  branch.changes > 0 && (
                    <span className="shrink-0 tabular-nums">
                      · {branch.changes}{" "}
                      {branch.changes === 1 ? "file" : "files"}
                    </span>
                  )
                ) : (
                  <span className="shrink-0">
                    · {branch.status === "merged" ? "Merged" : "Discarded"}
                  </span>
                )}
              </span>
            )}
            <span className="text-muted-foreground mt-auto flex min-w-0 items-center gap-1.5 pt-1.5 text-[12px]">
              <StatusGlyph state={thread.state} />
              <span className="flex min-w-0 flex-1 items-center gap-1.5">
                {steps && (
                  <span
                    className="text-faint-foreground shrink-0 font-mono text-[11px] tabular-nums"
                    title={`Step ${steps.done} of ${steps.total} done`}
                  >
                    {steps.done}/{steps.total}
                  </span>
                )}
                <StateLine
                  threadId={thread._id}
                  state={thread.state}
                  summary={thread.state === "done" ? "Done" : thread.summary}
                />
              </span>
              <time
                dateTime={new Date(thread.updatedAt).toISOString()}
                className="text-faint-foreground shrink-0 font-mono text-[11px] tabular-nums"
              >
                {shortRelativeTime(thread.updatedAt, now)}
              </time>
            </span>
          </Link>
        </ContextMenuTrigger>
        <ContextMenuContent className="w-48">
          {threadItems("context")}
        </ContextMenuContent>
      </ContextMenu>
      <DeleteThreadDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        onConfirm={() => actions.remove(ref)}
      />
      {branch ? (
        <BranchCardMenu
          {...menuProps}
          branch={branch}
          onGithub={Boolean(project?.git)}
        />
      ) : (
        <CardMenu {...menuProps} />
      )}
    </li>
  );
};

/**
 * The card's top-right corner: an unread dot and the ⋯ menu in one slot.
 * With a mouse the ⋯ replaces the dot while the card is hovered or holds
 * focus (so Tab reaches it); on touch both stay visible.
 */
const CardMenu = ({
  thread,
  unread,
  busy = false,
  before,
  children,
  threadItems,
}: {
  thread: BoardThread;
  unread: boolean;
  busy?: boolean;
  /** Shown left of the slot, e.g. the PR chip. */
  before?: ReactNode;
  /** Items above the thread's own (Review changes, Merge, …). */
  children?: ReactNode;
  threadItems: ReactNode;
}) => {
  const dot = (
    <span aria-hidden className="bg-foreground size-1.5 rounded-full" />
  );
  return (
    <div className="absolute top-1.5 right-1.5 flex items-center gap-0.5">
      {before}
      {unread && (
        <span className="flex size-7 items-center justify-center pointer-fine:hidden">
          {dot}
        </span>
      )}
      <span className="relative flex size-7 items-center justify-center pointer-coarse:size-10">
        {unread && (
          <span
            title="Unread"
            className="pointer-events-none absolute inset-0 flex items-center justify-center transition-opacity duration-(--duration-fast) group-focus-within/card:opacity-0 group-hover/card:opacity-0 pointer-coarse:hidden"
          >
            {dot}
            <span className="sr-only">Unread</span>
          </span>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={`Actions for ${thread.title}`}
              className={cn(
                "text-faint-foreground hover:text-foreground data-[state=open]:bg-muted data-[state=open]:text-foreground absolute inset-0 size-full transition-[opacity,background-color,color] duration-(--duration-fast)",
                // Hidden at rest with a mouse; always there on touch.
                !busy &&
                  "pointer-fine:opacity-0 pointer-fine:group-focus-within/card:opacity-100 pointer-fine:group-hover/card:opacity-100 pointer-fine:data-[state=open]:opacity-100",
              )}
            >
              {busy ? <Spinner className="size-4" /> : <EllipsisIcon />}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60">
            {children ?? (
              <DropdownMenuItem asChild>
                <Link
                  href={agentHref(thread.projectId, { thread: thread._id })}
                >
                  <ArrowUpRightIcon />
                  Open thread
                </Link>
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            {threadItems}
          </DropdownMenuContent>
        </DropdownMenu>
      </span>
    </div>
  );
};

/**
 * A branch card's ⋯ menu: Review changes, then Merge / Open pull request /
 * Discard once the branch is ready (open, with changes, not running), then
 * the thread's own items like every other card.
 */
const BranchCardMenu = ({
  thread,
  unread,
  threadItems,
  branch,
  onGithub,
}: {
  thread: BoardThread;
  unread: boolean;
  threadItems: ReactNode;
  branch: NonNullable<BoardThread["branch"]>;
  onGithub: boolean;
}) => {
  const router = useRouter();
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const { isOwner } = useProjectAccess(thread.projectId);
  const reviewHref = agentHref(thread.projectId, { thread: thread._id });
  const actions = useBranchActions(branch._id, {
    onConflicts: (conflicts) => {
      toast.error(conflicts.message, {
        action: { label: "Resolve", onClick: () => router.push(reviewHref) },
      });
    },
  });
  const ready =
    branch.status === "open" &&
    branch.changes > 0 &&
    thread.state !== "working" &&
    thread.state !== "needs_you";
  const busy = actions.busy !== null;

  return (
    <>
      <CardMenu
        thread={thread}
        unread={unread}
        busy={busy}
        threadItems={threadItems}
        before={
          branch.pr && (
            <PullRequestLink
              branchId={branch._id}
              pr={branch.pr}
              refresh={isOwner}
              className="bg-card max-sm:hidden"
            />
          )
        }
      >
        <DropdownMenuItem onSelect={() => router.push(reviewHref)}>
          <FileDiffIcon />
          Review changes
        </DropdownMenuItem>
        {branch.status === "open" && (
          <>
            <DropdownMenuItem
              disabled={!ready || busy}
              onSelect={() => void actions.merge()}
            >
              <GitMergeIcon />
              Merge to main
            </DropdownMenuItem>
            {!isOwner ? null : onGithub ? (
              <DropdownMenuItem
                disabled={!ready || busy}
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
            <DropdownMenuItem
              variant="destructive"
              disabled={!ready || busy}
              onSelect={() => setConfirmDiscard(true)}
            >
              <Undo2Icon />
              Discard branch…
            </DropdownMenuItem>
            {!ready && (
              <p className="text-faint-foreground px-2 pt-1 pb-1.5 text-[11.5px]">
                {branch.changes === 0
                  ? "No changes on this branch yet."
                  : "Merge and discard unlock when the agent finishes."}
              </p>
            )}
          </>
        )}
      </CardMenu>
      <AlertDialog open={confirmDiscard} onOpenChange={setConfirmDiscard}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Discard {branch.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              The branch&apos;s changes to {branch.changes}{" "}
              {branch.changes === 1 ? "file" : "files"} are thrown away. Main
              stays as it is, and the thread keeps its messages.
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
    </>
  );
};

export const ListRow = ({
  thread,
  detail,
  project,
  now,
}: {
  thread: BoardThread;
  detail?: string;
  project: Doc<"projects"> | undefined;
  now: number;
}) => {
  const unread = useIsUnread(thread, null);
  return (
    <li>
      <Link
        href={agentHref(thread.projectId, { thread: thread._id })}
        className="hover:bg-muted/60 focus-visible:outline-ring flex min-h-11 items-center gap-3 rounded-md px-3 py-2 text-[13px] focus-visible:outline-2 focus-visible:-outline-offset-2"
      >
        <StatusGlyph state={thread.state} unread={unread} />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5 sm:flex-row sm:items-center sm:gap-3">
          <RowTitle detail={detail} className="font-medium sm:flex-1">
            {thread.title}
          </RowTitle>
          <span className="text-faint-foreground flex min-w-0 items-center gap-1.5 text-[12px] sm:w-[45%]">
            <span className="max-w-[40%] shrink-0 truncate">
              {project?.name}
            </span>
            <span aria-hidden>·</span>
            <StateLine
              threadId={thread._id}
              state={thread.state}
              summary={thread.summary}
            />
          </span>
        </span>
        <time
          dateTime={new Date(thread.updatedAt).toISOString()}
          className="text-faint-foreground w-9 shrink-0 text-right font-mono text-[11px] tabular-nums"
        >
          {shortRelativeTime(thread.updatedAt, now)}
        </time>
      </Link>
    </li>
  );
};
