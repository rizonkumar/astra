"use client";

import { useMutation, useQuery } from "convex/react";
import {
  ArrowUpRightIcon,
  CheckIcon,
  ChevronDownIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  CircleDotIcon,
  EllipsisIcon,
  FileDiffIcon,
  GitBranchIcon,
  GitMergeIcon,
  GitPullRequestArrowIcon,
  LayoutGridIcon,
  LoaderCircleIcon,
  ListIcon,
  PlusIcon,
  SearchIcon,
  Undo2Icon,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";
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
import { Skeleton } from "@/components/ui/skeleton";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { PullRequestLink } from "@/features/branches/components/pull-request-link";
import { useBranchActions } from "@/features/branches/hooks/use-branch-actions";
import { NOT_ON_GITHUB } from "@/features/branches/lib/constants";
import { SegmentedControl } from "@/features/conversations/components/segmented-control";
import { DASHBOARD_HREF } from "@/lib/routes";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import type { Doc, Id } from "../../../../convex/_generated/dataModel";
import { useNow } from "../hooks/use-now";
import { shortRelativeTime } from "../lib/relative-time";
import { agentHref } from "../lib/routes";
import {
  COLUMNS,
  useIsUnread,
  useSeenThreads,
  useThreadBoard,
  type BoardThread,
} from "../lib/thread-state";
import { useAgentUiStore, type BoardLayout } from "../store/use-agent-ui-store";
import { AgentHeader } from "./agent-header";
import {
  DeleteThreadDialog,
  ThreadMenuItems,
  useThreadMenuActions,
} from "./thread-actions";
import { StateLine, StatusGlyph } from "./thread-status";

type ColumnId = (typeof COLUMNS)[number]["id"];

const columnOf = (thread: BoardThread): ColumnId =>
  COLUMNS.find((column) =>
    (column.states as readonly string[]).includes(thread.state),
  )?.id ?? "done";

const LAYOUTS = [
  {
    value: "board" as const,
    label: "Board",
    icon: <LayoutGridIcon aria-hidden />,
  },
  { value: "list" as const, label: "List", icon: <ListIcon aria-hidden /> },
];

const FilterPill = ({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
}) => {
  const current = options.find((option) => option.value === value);
  const active = value !== "all";
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn(
          "focus-visible:outline-ring flex h-7 max-w-[14rem] items-center gap-1 rounded-full border px-3 text-[12.5px] transition-colors duration-(--duration-fast) focus-visible:outline-2 pointer-coarse:h-10",
          active
            ? "bg-muted text-foreground"
            : "text-muted-foreground hover:text-foreground",
        )}
      >
        <span className="shrink-0">
          {label}
          {active && ":"}
        </span>
        {active && (
          <span className="truncate font-medium">{current?.label}</span>
        )}
        <ChevronDownIcon className="size-3.5 shrink-0" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-52">
        {options.map((option) => (
          <DropdownMenuItem
            key={option.value}
            onSelect={() => onChange(option.value)}
          >
            <span className="min-w-0 flex-1 truncate">{option.label}</span>
            {option.value === value && <CheckIcon />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

type CardRef = BoardThread & {
  archived: boolean;
  settle?: "settle" | "unsettle";
};

const Card = ({
  thread,
  project,
  now,
}: {
  thread: BoardThread;
  project: Doc<"projects"> | undefined;
  now: number;
}) => {
  const unread = useIsUnread(thread, null);
  const actions = useThreadMenuActions();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const branch = thread.branch;
  const branchOpen = branch?.status === "open";
  const ref: CardRef = {
    ...thread,
    archived: false,
    settle: thread.settled
      ? ("unsettle" as const)
      : thread.settleable
        ? ("settle" as const)
        : undefined,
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
            title={thread.title}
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
                {thread.state === "working" && thread.steps && (
                  <span
                    className="text-faint-foreground shrink-0 font-mono text-[11px] tabular-nums"
                    title={`Step ${thread.steps.done} of ${thread.steps.total} done`}
                  >
                    {thread.steps.done}/{thread.steps.total}
                  </span>
                )}
                <StateLine
                  threadId={thread._id}
                  state={thread.state}
                  activity={thread.state === "working" ? thread.activity : null}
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
              {busy ? (
                <LoaderCircleIcon className="animate-spin" />
              ) : (
                <EllipsisIcon />
              )}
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
            {onGithub ? (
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
    </>
  );
};

const ListRow = ({
  thread,
  project,
  now,
}: {
  thread: BoardThread;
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
          <span className="min-w-0 truncate font-medium sm:flex-1">
            {thread.title}
          </span>
          <span className="text-faint-foreground flex min-w-0 items-center gap-1.5 text-[12px] sm:w-[45%]">
            <span className="max-w-[40%] shrink-0 truncate">
              {project?.name}
            </span>
            <span aria-hidden>·</span>
            <StateLine
              threadId={thread._id}
              state={thread.state}
              activity={thread.activity}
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

const LANE_ICONS: Record<ColumnId, ReactNode> = {
  running: <CircleDashedIcon aria-hidden />,
  review: <CircleDotIcon aria-hidden />,
  done: <CircleCheckIcon aria-hidden />,
};

const LANE_EMPTY: Record<ColumnId, string> = {
  running: "Nothing running",
  review: "Nothing needs you",
  done: "Nothing done yet",
};

/**
 * One board lane: a quiet rounded surface with its own scroll, a header with
 * the lane's icon, count and ⋯ menu, then its cards.
 */
const Lane = ({
  id,
  label,
  threads,
  solo,
  onSolo,
  children,
}: {
  id: ColumnId;
  label: string;
  threads: BoardThread[];
  /** The board shows only this lane. */
  solo: boolean;
  onSolo: (solo: boolean) => void;
  children: ReactNode;
}) => {
  const markSeen = useSeenThreads((store) => store.markSeen);
  const setSettled = useMutation(api.conversations.setSettled);
  const settleable = threads.filter((thread) => thread.settleable);
  const settleAll = () => {
    const ids = settleable.map((thread) => thread._id);
    Promise.all(ids.map((id) => setSettled({ id, settled: true })))
      .then(() =>
        toast(`Settled ${ids.length} thread${ids.length === 1 ? "" : "s"}`, {
          action: {
            label: "Undo",
            onClick: () =>
              void Promise.all(
                ids.map((id) => setSettled({ id, settled: false })),
              ),
          },
        }),
      )
      .catch(() => toast.error("Couldn't settle the threads."));
  };
  return (
    <section
      aria-label={label}
      className="bg-sidebar flex min-h-0 min-w-0 flex-col rounded-xl md:max-h-full"
    >
      <header className="flex h-10 shrink-0 items-center gap-2 pr-1.5 pl-3">
        <span className="text-muted-foreground flex size-4 items-center justify-center [&_svg]:size-3.5 [&_svg]:stroke-[1.75]">
          {LANE_ICONS[id]}
        </span>
        <h2
          className={cn(
            "text-[13px] font-medium",
            threads.length === 0 && "max-md:text-muted-foreground",
          )}
        >
          {label}
        </h2>
        <span className="text-faint-foreground font-mono text-[12px] tabular-nums">
          {threads.length}
        </span>
        <span className="flex-1" />
        <DropdownMenu>
          <Tooltip>
            <TooltipTrigger asChild>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`${label} options`}
                  className="text-faint-foreground hover:text-foreground data-[state=open]:bg-muted size-7 pointer-coarse:size-10"
                >
                  <EllipsisIcon />
                </Button>
              </DropdownMenuTrigger>
            </TooltipTrigger>
            <TooltipContent>Lane options</TooltipContent>
          </Tooltip>
          <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuItem onSelect={() => onSolo(!solo)}>
              {solo ? "Show all lanes" : `Show only ${label.toLowerCase()}`}
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={threads.length === 0}
              onSelect={() =>
                threads.forEach((thread) =>
                  markSeen(thread._id, thread.updatedAt),
                )
              }
            >
              Mark all as read
            </DropdownMenuItem>
            {settleable.length > 0 && (
              <DropdownMenuItem onSelect={settleAll}>
                Settle all {settleable.length}
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </header>
      {threads.length === 0 ? (
        // Stacked on a phone an empty lane is only its header; side by side
        // it keeps a line so the column doesn't read as broken.
        <p className="text-faint-foreground flex h-24 items-center justify-center text-[12.5px] max-md:hidden">
          {LANE_EMPTY[id]}
        </p>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
          {children}
        </div>
      )}
    </section>
  );
};

/**
 * `/agent`: every thread across projects as a Board (Running · Waiting for
 * review · Done) or a List, with Status / Project filters and search.
 */
export const AgentHome = () => {
  const router = useRouter();
  const params = useSearchParams();
  const projects = useQuery(api.projects.get);
  const board = useThreadBoard();
  const layout = useAgentUiStore((s) => s.boardLayout);
  const setLayout = useAgentUiStore((s) => s.setBoardLayout);
  const [search, setSearch] = useState("");
  const [projectFilter, setProjectFilter] = useState("all");
  const status = params.get("status") ?? "all";
  const now = useNow();

  const projectsById = useMemo(
    () => new Map((projects ?? []).map((p) => [p._id, p])),
    [projects],
  );

  const needle = search.trim().toLowerCase();
  const threads = (board ?? []).filter(
    (thread) =>
      (status === "all" || columnOf(thread) === status) &&
      (projectFilter === "all" || thread.projectId === projectFilter) &&
      (!needle ||
        thread.title.toLowerCase().includes(needle) ||
        projectsById
          .get(thread.projectId)
          ?.name.toLowerCase()
          .includes(needle)),
  );

  const setStatus = (value: string) =>
    router.replace(value === "all" ? "/agent" : `/agent?status=${value}`);

  const newThreadProject = projects?.[0]?._id as Id<"projects"> | undefined;
  const columns = COLUMNS.filter(
    (column) => status === "all" || column.id === status,
  );

  return (
    <>
      <AgentHeader project={null} title="Threads">
        <SegmentedControl<BoardLayout>
          label="View"
          className="max-sm:[&_[data-slot=segment-label]]:sr-only"
          value={layout}
          options={LAYOUTS}
          onChange={setLayout}
        />
        {newThreadProject && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                asChild
                variant="ghost"
                size="icon-sm"
                className="text-muted-foreground sm:hidden pointer-coarse:size-10"
              >
                <Link
                  href={agentHref(newThreadProject)}
                  aria-label="New thread"
                >
                  <PlusIcon />
                </Link>
              </Button>
            </TooltipTrigger>
            <TooltipContent>New thread</TooltipContent>
          </Tooltip>
        )}
      </AgentHeader>
      <main
        className={cn(
          "flex min-h-0 flex-1 flex-col overflow-y-auto",
          layout === "board" && "md:overflow-hidden",
        )}
      >
        <div
          className={cn(
            "mx-auto flex w-full max-w-6xl flex-col gap-4 px-3 pt-3 sm:px-6",
            layout === "board" ? "pb-4 md:min-h-0 md:flex-1" : "pb-10",
          )}
        >
          <div className="flex flex-wrap items-center gap-2">
            <FilterPill
              label="Status"
              value={status}
              onChange={setStatus}
              options={[
                { value: "all", label: "All" },
                ...COLUMNS.map((c) => ({ value: c.id, label: c.label })),
              ]}
            />
            <FilterPill
              label="Project"
              value={projectFilter}
              onChange={setProjectFilter}
              options={[
                { value: "all", label: "All projects" },
                ...(projects ?? []).map((p) => ({
                  value: p._id,
                  label: p.name,
                })),
              ]}
            />
            <label className="focus-within:border-ring text-muted-foreground flex h-7 min-w-0 flex-1 items-center gap-1.5 rounded-full border px-3 sm:max-w-64 sm:flex-none pointer-coarse:h-10">
              <SearchIcon aria-hidden className="size-3.5 shrink-0" />
              <span className="sr-only">Search threads</span>
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search"
                className="placeholder:text-faint-foreground text-foreground min-w-0 flex-1 bg-transparent text-[12.5px] outline-none"
              />
            </label>
            <span className="flex-1 max-sm:hidden" />
            {newThreadProject && (
              <Button asChild size="sm" className="max-sm:hidden">
                <Link href={agentHref(newThreadProject)}>
                  <PlusIcon />
                  New thread
                </Link>
              </Button>
            )}
          </div>

          {board === undefined || projects === undefined ? (
            <div
              className="grid gap-3 md:min-h-0 md:flex-1 md:grid-cols-3"
              aria-hidden
            >
              {[2, 1, 2].map((cards, key) => (
                <div
                  key={key}
                  className="bg-sidebar flex flex-col gap-2 rounded-xl px-2 pb-2"
                >
                  <div className="flex h-10 items-center gap-2 px-1">
                    <Skeleton className="size-4 rounded-full" />
                    <Skeleton className="h-3.5 w-24" />
                  </div>
                  {Array.from({ length: cards }, (_, card) => (
                    <div
                      key={card}
                      className="bg-card edge-paper flex min-h-24 flex-col gap-2 rounded-lg px-3 py-2.5"
                    >
                      <Skeleton className="h-3 w-20" />
                      <Skeleton className="h-3.5 w-3/4" />
                      <Skeleton className="mt-auto h-3 w-1/2" />
                    </div>
                  ))}
                </div>
              ))}
            </div>
          ) : board.length === 0 ? (
            <div className="flex flex-col items-start gap-2 py-10">
              <p className="font-display text-[22px] font-semibold tracking-[-0.02em]">
                No threads yet
              </p>
              <p className="text-muted-foreground text-[15px]">
                Start a thread and the agent&apos;s work shows up here.
              </p>
              <Button asChild className="mt-2">
                <Link
                  href={
                    newThreadProject
                      ? agentHref(newThreadProject)
                      : DASHBOARD_HREF
                  }
                >
                  <PlusIcon />
                  {newThreadProject ? "New thread" : "Create a project"}
                </Link>
              </Button>
            </div>
          ) : layout === "board" ? (
            <div
              className="grid gap-3 md:min-h-0 md:flex-1 md:[grid-template-columns:var(--lanes)]"
              style={
                {
                  // An empty lane shrinks so the busy ones get the room.
                  "--lanes": columns
                    .map((column) =>
                      threads.some((t) => columnOf(t) === column.id)
                        ? "minmax(0,1fr)"
                        : "minmax(0,13rem)",
                    )
                    .join(" "),
                } as React.CSSProperties
              }
            >
              {columns.map((column) => {
                const items = threads.filter((t) => columnOf(t) === column.id);
                return (
                  <Lane
                    key={column.id}
                    id={column.id}
                    label={column.label}
                    threads={items}
                    solo={status === column.id}
                    onSolo={(solo) => setStatus(solo ? column.id : "all")}
                  >
                    <ul className="flex flex-col gap-2">
                      {items.map((thread) => (
                        <Card
                          key={thread._id}
                          thread={thread}
                          project={projectsById.get(thread.projectId)}
                          now={now}
                        />
                      ))}
                    </ul>
                  </Lane>
                );
              })}
            </div>
          ) : threads.length === 0 ? (
            <p className="text-muted-foreground py-6 text-[13px]">
              No threads match these filters.
            </p>
          ) : (
            <ul className="-mx-3 flex flex-col">
              {threads.map((thread) => (
                <ListRow
                  key={thread._id}
                  thread={thread}
                  project={projectsById.get(thread.projectId)}
                  now={now}
                />
              ))}
            </ul>
          )}
        </div>
      </main>
    </>
  );
};
