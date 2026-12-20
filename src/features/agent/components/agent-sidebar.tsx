"use client";

import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import {
  ChevronRightIcon,
  CircleCheckIcon,
  CodeXmlIcon,
  EllipsisIcon,
  FileDiffIcon,
  FolderIcon,
  FolderOpenIcon,
  GitBranchIcon,
  PencilIcon,
  Trash2Icon,
  LayoutGridIcon,
  ListFilterIcon,
  MessagesSquareIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  PinIcon,
  PlusIcon,
  SearchIcon,
  SquarePenIcon,
  XIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { toast } from "sonner";

import { LogoMark } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { EmptyState } from "@/components/empty-state";
import { Kbd } from "@/components/ui/kbd";
import { CommandKbd } from "@/features/workbench/components/keybinding-kbd";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { UserMenu } from "@/features/auth/components/user-menu";
import { useProjectThreads } from "@/features/conversations/hooks/use-conversations";
import type { ThreadSummary } from "@/features/conversations/types";
import { DeleteProjectDialog } from "@/features/projects/components/delete-project-dialog";
import { RenameProjectDialog } from "@/features/projects/components/rename-project-dialog";
import { DASHBOARD_HREF } from "@/lib/routes";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import type { Doc, Id } from "../../../../convex/_generated/dataModel";
import { useIsDesktop } from "../hooks/use-media-query";
import { useNow } from "../hooks/use-now";
import { shortRelativeTime, timeBucket } from "../lib/relative-time";
import { agentHref, editorHref } from "../lib/routes";
import {
  useIsUnread,
  useThreadBoard,
  type BoardThread,
} from "../lib/thread-state";
import {
  openOverview,
  useAgentUiStore,
  type SidebarGrouping,
} from "../store/use-agent-ui-store";
import { SidebarUserRow } from "./sidebar-user-row";
import {
  DeleteThreadDialog,
  InlineTitleInput,
  MENU_PARTS,
  ThreadMenuItems,
  useThreadMenuActions,
  type MenuKind,
  type ThreadRef,
} from "./thread-actions";
import { StateLine, StatusGlyph } from "./thread-status";

const THREADS_PER_PROJECT = 6;
const SEARCH_PAGE = 100;

/** Fired by the collapsed rail's Search once the sidebar is open again. */
const OPEN_SEARCH_EVENT = "flint:agent-sidebar-search";

/** Thread links the ↑/↓ keys move between. */
const THREAD_LINK = "data-thread-link";

const rowBase =
  "focus-visible:outline-ring flex min-w-0 items-center rounded-md transition-colors duration-(--duration-fast) focus-visible:outline-2 focus-visible:-outline-offset-2";
const rowIdle = "text-muted-foreground hover:bg-muted/60 hover:text-foreground";
const rowActive = "bg-muted text-foreground";

/* ───────────────────────────── nav ───────────────────────────── */

const NavRow = ({
  icon,
  label,
  active,
  href,
  onClick,
  trailing,
}: {
  icon: ReactNode;
  label: string;
  active?: boolean;
  href?: string;
  onClick?: () => void;
  trailing?: ReactNode;
}) => {
  const className = cn(
    rowBase,
    "group/nav h-8 w-full gap-2.5 px-2 text-left text-[13.5px] pointer-coarse:h-10 [&_svg.lucide]:size-4",
    active ? rowActive : rowIdle,
  );
  const body = (
    <>
      <span className="flex size-4 shrink-0 items-center justify-center">
        {icon}
      </span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {trailing}
    </>
  );
  return href ? (
    <Link
      href={href}
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={className}
    >
      {body}
    </Link>
  ) : (
    <button type="button" onClick={onClick} className={className}>
      {body}
    </button>
  );
};

/* ─────────────────────────── row frame ─────────────────────────── */

/** Which settle item a thread's menu offers, from its Board row. */
const settleOption = (
  board: Pick<BoardThread, "settled" | "settleable"> | undefined,
): ThreadRef["settle"] => {
  if (board?.settled) return "unsettle";
  return board?.settleable ? "settle" : undefined;
};

/**
 * Wraps a thread row with its actions: a ⋯ button that replaces the time on
 * hover or focus, the same items on right-click (long-press on touch), inline
 * rename and the delete confirmation.
 */
const ThreadRowFrame = ({
  thread,
  activeThreadId,
  height,
  children,
}: {
  thread: ThreadRef;
  activeThreadId: Id<"conversations"> | null;
  /** Row height class, so the rename field keeps the row's size. */
  height: string;
  children: ReactNode;
}) => {
  const actions = useThreadMenuActions();
  const [renaming, setRenaming] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const items = (kind: "dropdown" | "context") => (
    <ThreadMenuItems
      kind={kind}
      thread={thread}
      onRename={() => setRenaming(true)}
      onTogglePin={() => void actions.togglePin(thread)}
      onToggleSettled={() => actions.toggleSettled(thread)}
      onCopyLink={() => void actions.copyLink(thread)}
      onToggleArchive={() => actions.toggleArchive(thread, activeThreadId)}
      onDelete={() => setConfirmDelete(true)}
    />
  );

  return (
    <li className="group/row relative" data-menu-open={menuOpen || undefined}>
      {renaming ? (
        <div
          className={cn("bg-muted flex items-center rounded-md px-1.5", height)}
        >
          <InlineTitleInput
            title={thread.title}
            onSave={(title) => actions.rename(thread._id, title)}
            onDone={() => setRenaming(false)}
            className="h-6 text-[13px]"
          />
        </div>
      ) : (
        <ContextMenu>
          <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
          <ContextMenuContent className="w-48">
            {items("context")}
          </ContextMenuContent>
        </ContextMenu>
      )}
      {!renaming && (
        <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={`Options for ${thread.title}`}
              className="text-muted-foreground hover:text-foreground data-[state=open]:bg-muted data-[state=open]:text-foreground absolute top-1 right-1 size-6 opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 pointer-coarse:hidden [&_svg]:size-3.5"
            >
              <EllipsisIcon />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" side="right" className="w-48">
            {items("dropdown")}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      <DeleteThreadDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        onConfirm={() => actions.remove(thread, activeThreadId)}
      />
    </li>
  );
};

/** Time on a row; hidden while the row's ⋯ button shows in its place. */
const RowTime = ({ at, now }: { at: number; now: number }) => (
  <time
    dateTime={new Date(at).toISOString()}
    className="text-faint-foreground shrink-0 text-right font-mono text-[11px] tabular-nums group-data-[menu-open]/row:opacity-0 group-focus-within/row:pointer-fine:opacity-0 group-hover/row:pointer-fine:opacity-0"
  >
    {shortRelativeTime(at, now)}
  </time>
);

/* ─────────────────────────── by time ─────────────────────────── */

const TimeThreadRow = ({
  thread,
  project,
  active,
  activeThreadId,
  now,
  onNavigate,
}: {
  thread: BoardThread;
  project: Doc<"projects"> | undefined;
  active: boolean;
  activeThreadId: Id<"conversations"> | null;
  now: number;
  onNavigate: () => void;
}) => {
  const unread = useIsUnread(thread, activeThreadId);
  const branch = project?.git?.branch;
  return (
    <ThreadRowFrame
      thread={{ ...thread, archived: false, settle: settleOption(thread) }}
      activeThreadId={activeThreadId}
      height="h-11 pointer-coarse:h-12"
    >
      <Link
        href={agentHref(thread.projectId, { thread: thread._id })}
        aria-current={active ? "page" : undefined}
        onClick={onNavigate}
        title={thread.title}
        {...{ [THREAD_LINK]: "" }}
        className={cn(
          rowBase,
          "h-11 items-start gap-2.5 px-2 py-1 pointer-coarse:h-12",
          active ? rowActive : rowIdle,
        )}
      >
        <span className="flex h-[18px] items-center">
          <StatusGlyph state={thread.state} unread={unread} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex min-w-0 items-center gap-2">
            <span
              className={cn(
                "min-w-0 flex-1 truncate text-[13px] leading-[18px] font-medium",
                active || unread ? "text-foreground" : "text-foreground/85",
              )}
            >
              {thread.title}
            </span>
            <RowTime at={thread.updatedAt} now={now} />
          </span>
          <span className="text-faint-foreground flex min-w-0 items-center gap-1.5 text-[11.5px] leading-4">
            <span className="max-w-[45%] shrink-0 truncate">
              {project?.name ?? "Project"}
            </span>
            {branch && (
              <span className="flex min-w-0 shrink items-center gap-0.5">
                <GitBranchIcon aria-hidden className="size-3 shrink-0" />
                <span className="truncate font-mono text-[11px]">{branch}</span>
              </span>
            )}
            <span aria-hidden>·</span>
            <StateLine
              threadId={thread._id}
              state={thread.state}
              activity={thread.activity}
              summary={thread.state === "done" ? "Done" : thread.summary}
            />
          </span>
        </span>
      </Link>
    </ThreadRowFrame>
  );
};

const BUCKETS = [
  { id: "recent", label: "Recent" },
  { id: "yesterday", label: "Yesterday" },
  { id: "earlier", label: "Earlier" },
] as const;

const GroupLabel = ({
  children,
  count,
}: {
  children: ReactNode;
  count?: number;
}) => (
  <h3 className="text-faint-foreground flex h-7 items-center gap-1.5 px-2 text-[11.5px] font-medium">
    {children}
    {count !== undefined && (
      <span className="font-mono tabular-nums">{count}</span>
    )}
  </h3>
);

const ByTime = ({
  board,
  projects,
  activeThreadId,
  now,
  onNavigate,
}: {
  board: BoardThread[];
  projects: Map<Id<"projects">, Doc<"projects">>;
  activeThreadId: Id<"conversations"> | null;
  now: number;
  onNavigate: () => void;
}) => {
  const [showEarlier, setShowEarlier] = useState(false);
  if (board.length === 0) {
    return (
      <EmptyState size="inline" icon={MessagesSquareIcon}>
        No threads yet. Start one with New thread.
      </EmptyState>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      {BUCKETS.map((bucket) => {
        const threads = board.filter(
          (thread) =>
            !thread.pinned && timeBucket(thread.updatedAt, now) === bucket.id,
        );
        if (threads.length === 0) return null;
        const collapsible = bucket.id === "earlier";
        const open = !collapsible || showEarlier;
        return (
          <section key={bucket.id} aria-label={bucket.label}>
            {collapsible ? (
              <button
                type="button"
                aria-expanded={open}
                onClick={() => setShowEarlier(!open)}
                className="text-faint-foreground hover:text-foreground focus-visible:outline-ring flex h-7 w-full items-center gap-1 rounded-md px-2 text-[11.5px] font-medium focus-visible:outline-2"
              >
                {bucket.label}
                <ChevronRightIcon
                  aria-hidden
                  className={cn(
                    "size-3 transition-transform duration-(--duration-fast)",
                    open && "rotate-90",
                  )}
                />
                <span className="ml-auto font-mono tabular-nums">
                  {threads.length}
                </span>
              </button>
            ) : (
              <GroupLabel>{bucket.label}</GroupLabel>
            )}
            {open && (
              <ul className="flex flex-col gap-px">
                {threads.map((thread) => (
                  <TimeThreadRow
                    key={thread._id}
                    thread={thread}
                    project={projects.get(thread.projectId)}
                    active={thread._id === activeThreadId}
                    activeThreadId={activeThreadId}
                    now={now}
                    onNavigate={onNavigate}
                  />
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
};

/* ────────────────────────── by project ────────────────────────── */

const ProjectThreadRow = ({
  thread,
  boardThread,
  active,
  activeThreadId,
  now,
  showProject,
  indent = true,
  onNavigate,
}: {
  thread: ThreadSummary;
  boardThread: BoardThread | undefined;
  active: boolean;
  activeThreadId: Id<"conversations"> | null;
  now: number;
  showProject?: string;
  /** Rows under a project heading line up with its name. */
  indent?: boolean;
  onNavigate: () => void;
}) => {
  const state =
    boardThread?.state ?? (thread.status === "processing" ? "working" : "done");
  const unread = useIsUnread(
    { _id: thread._id, updatedAt: thread.updatedAt, state },
    activeThreadId,
  );
  const archived = thread.archivedAt !== null;
  return (
    <ThreadRowFrame
      thread={{
        ...thread,
        pinned: thread.pinnedAt !== null,
        archived,
        settle: settleOption(boardThread),
      }}
      activeThreadId={activeThreadId}
      height="h-8 pointer-coarse:h-10"
    >
      <Link
        href={agentHref(thread.projectId, { thread: thread._id })}
        aria-current={active ? "page" : undefined}
        onClick={onNavigate}
        title={
          boardThread?.activity
            ? `${thread.title} · ${boardThread.activity}`
            : thread.title
        }
        {...{ [THREAD_LINK]: "" }}
        className={cn(
          rowBase,
          "h-8 gap-2 pr-2 text-[13px] pointer-coarse:h-10",
          indent ? "pl-6" : "pl-2",
          active ? rowActive : rowIdle,
          unread && !active && "text-foreground",
          archived && "text-faint-foreground",
        )}
      >
        <StatusGlyph state={state} unread={unread} />
        <span className="min-w-0 flex-1 truncate">
          {thread.title}
          {showProject && (
            <span className="text-faint-foreground"> · {showProject}</span>
          )}
        </span>
        <RowTime at={thread.updatedAt} now={now} />
      </Link>
    </ThreadRowFrame>
  );
};

const ProjectThreads = ({
  projectId,
  boardById,
  activeThreadId,
  now,
  onNavigate,
}: {
  projectId: Id<"projects">;
  boardById: Map<Id<"conversations">, BoardThread>;
  activeThreadId: Id<"conversations"> | null;
  now: number;
  onNavigate: () => void;
}) => {
  const { results, status, loadMore } = useProjectThreads(
    projectId,
    THREADS_PER_PROJECT,
  );

  if (status === "LoadingFirstPage") {
    return (
      <div className="flex flex-col gap-2 py-2 pr-2 pl-8" aria-hidden>
        <Skeleton className="h-3 w-4/5" />
        <Skeleton className="h-3 w-3/5" />
      </div>
    );
  }

  const visible = results.filter(
    (thread) => thread.pinnedAt === null && thread.archivedAt === null,
  );

  return (
    <ul className="flex flex-col gap-px">
      {visible.length === 0 && status === "Exhausted" && (
        <li className="text-faint-foreground flex h-8 items-center pl-8 text-xs">
          {results.length === 0 ? "No threads yet" : "No other threads"}
        </li>
      )}
      {visible.map((thread) => (
        <ProjectThreadRow
          key={thread._id}
          thread={thread}
          boardThread={boardById.get(thread._id)}
          active={thread._id === activeThreadId}
          activeThreadId={activeThreadId}
          now={now}
          onNavigate={onNavigate}
        />
      ))}
      {status !== "Exhausted" && (
        <li>
          <button
            type="button"
            disabled={status === "LoadingMore"}
            onClick={() => loadMore(THREADS_PER_PROJECT * 2)}
            className="text-faint-foreground hover:text-foreground focus-visible:outline-ring h-7 w-full rounded-md pl-8 text-left text-xs focus-visible:outline-2 pointer-coarse:h-10"
          >
            {status === "LoadingMore" ? "Loading…" : "Show more"}
          </button>
        </li>
      )}
    </ul>
  );
};

/**
 * A project's right-click and ⋯ menu: new thread, open in the Editor,
 * rename, settle every thread that asks for attention, delete.
 */
const ProjectMenuItems = ({
  kind,
  settleCount,
  onNewThread,
  onOpenEditor,
  onRename,
  onSettleAll,
  onDelete,
}: {
  kind: MenuKind;
  settleCount: number;
  onNewThread: () => void;
  onOpenEditor: () => void;
  onRename: () => void;
  onSettleAll: () => void;
  onDelete: () => void;
}) => {
  const { Item, Separator } = MENU_PARTS[kind];
  return (
    <>
      <Item onSelect={onNewThread}>
        <SquarePenIcon />
        New thread
      </Item>
      <Item onSelect={onOpenEditor}>
        <CodeXmlIcon />
        Open in Editor
      </Item>
      <Item onSelect={onRename}>
        <PencilIcon />
        Rename…
      </Item>
      {settleCount > 0 && (
        <Item onSelect={onSettleAll}>
          <CircleCheckIcon />
          Settle {settleCount} thread{settleCount === 1 ? "" : "s"}
        </Item>
      )}
      <Separator />
      <Item variant="destructive" onSelect={onDelete}>
        <Trash2Icon />
        Delete project…
      </Item>
    </>
  );
};

const ProjectGroup = ({
  project,
  expanded,
  active,
  boardById,
  activeThreadId,
  now,
  onNavigate,
}: {
  project: Doc<"projects">;
  expanded: boolean;
  active: boolean;
  boardById: Map<Id<"conversations">, BoardThread>;
  activeThreadId: Id<"conversations"> | null;
  now: number;
  onNavigate: () => void;
}) => {
  const router = useRouter();
  const setProjectExpanded = useAgentUiStore((s) => s.setProjectExpanded);
  const setSettled = useMutation(api.conversations.setSettled);
  const [menuOpen, setMenuOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const Folder = expanded ? FolderOpenIcon : FolderIcon;

  const settleable = [...boardById.values()].filter(
    (thread) => thread.projectId === project._id && thread.settleable,
  );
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

  const items = (kind: MenuKind) => (
    <ProjectMenuItems
      kind={kind}
      settleCount={settleable.length}
      onNewThread={() => {
        router.push(agentHref(project._id));
        onNavigate();
      }}
      onOpenEditor={() => router.push(editorHref(project._id))}
      onRename={() => setRenaming(true)}
      onSettleAll={settleAll}
      onDelete={() => setDeleting(true)}
    />
  );

  return (
    <li className="flex flex-col">
      <div
        className="group/project relative flex items-center"
        data-menu-open={menuOpen || undefined}
      >
        <ContextMenu>
          <ContextMenuTrigger asChild>
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => setProjectExpanded(project._id, !expanded)}
              className={cn(
                rowBase,
                "h-8 flex-1 gap-2 px-2 text-left text-[13.5px] pointer-coarse:h-10",
                active ? "text-foreground hover:bg-muted/60" : rowIdle,
              )}
            >
              <Folder aria-hidden className="size-4 shrink-0" />
              <span className="truncate">{project.name}</span>
            </button>
          </ContextMenuTrigger>
          <ContextMenuContent className="w-52">
            {items("context")}
          </ContextMenuContent>
        </ContextMenu>
        <div className="flex shrink-0 items-center opacity-0 group-focus-within/project:opacity-100 group-hover/project:opacity-100 group-data-[menu-open]/project:opacity-100 pointer-coarse:opacity-100">
          <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={`Options for ${project.name}`}
                className="text-muted-foreground hover:text-foreground data-[state=open]:bg-muted data-[state=open]:text-foreground [&_svg]:size-3.5"
              >
                <EllipsisIcon />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" side="right" className="w-52">
              {items("dropdown")}
            </DropdownMenuContent>
          </DropdownMenu>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                asChild
                variant="ghost"
                size="icon-xs"
                className="text-muted-foreground hover:text-foreground"
              >
                <Link
                  href={agentHref(project._id)}
                  aria-label={`New thread in ${project.name}`}
                  onClick={onNavigate}
                >
                  <PlusIcon />
                </Link>
              </Button>
            </TooltipTrigger>
            <TooltipContent>New thread</TooltipContent>
          </Tooltip>
        </div>
      </div>
      {expanded && (
        <ProjectThreads
          projectId={project._id}
          boardById={boardById}
          activeThreadId={activeThreadId}
          now={now}
          onNavigate={onNavigate}
        />
      )}
      <RenameProjectDialog
        project={renaming ? project : null}
        onOpenChange={(open) => !open && setRenaming(false)}
      />
      <DeleteProjectDialog
        project={deleting ? project : null}
        onOpenChange={(open) => !open && setDeleting(false)}
        onDeleted={() => {
          if (active) router.replace("/agent");
        }}
      />
    </li>
  );
};

/* ─────────────────────────── search ─────────────────────────── */

/** Flat list of the user's threads matching the search, across projects. */
const SearchResults = ({
  search,
  projects,
  boardById,
  activeThreadId,
  now,
  onNavigate,
}: {
  search: string;
  projects: Doc<"projects">[];
  boardById: Map<Id<"conversations">, BoardThread>;
  activeThreadId: Id<"conversations"> | null;
  now: number;
  onNavigate: () => void;
}) => {
  const { results, status } = usePaginatedQuery(
    api.conversations.listMine,
    {},
    { initialNumItems: SEARCH_PAGE },
  );
  const needle = search.toLowerCase();
  const names = new Map(projects.map((p) => [p._id, p.name]));
  const showArchived = useAgentUiStore((s) => s.showArchived);
  const matches = results.filter(
    (thread) =>
      (showArchived || thread.archivedAt === null) &&
      (thread.title.toLowerCase().includes(needle) ||
        names.get(thread.projectId)?.toLowerCase().includes(needle)),
  );

  if (status === "LoadingFirstPage") {
    return <Skeleton className="mx-2 h-3 w-3/4" />;
  }
  if (matches.length === 0) {
    return (
      <EmptyState size="inline" icon={SearchIcon}>
        No threads match “{search}”.
      </EmptyState>
    );
  }
  return (
    <ul aria-label="Matching threads" className="flex flex-col gap-px">
      {matches.map((thread) => (
        <ProjectThreadRow
          key={thread._id}
          thread={thread}
          boardThread={boardById.get(thread._id)}
          active={thread._id === activeThreadId}
          activeThreadId={activeThreadId}
          now={now}
          showProject={names.get(thread.projectId)}
          indent={false}
          onNavigate={onNavigate}
        />
      ))}
    </ul>
  );
};

/* ───────────────────────── pinned, archived ───────────────────────── */

/** Pinned threads, above either grouping; nothing when none are pinned. */
const PinnedThreads = ({
  projects,
  boardById,
  activeThreadId,
  now,
  onNavigate,
}: {
  projects: Map<Id<"projects">, Doc<"projects">>;
  boardById: Map<Id<"conversations">, BoardThread>;
  activeThreadId: Id<"conversations"> | null;
  now: number;
  onNavigate: () => void;
}) => {
  const pinned = useQuery(api.conversations.listPinned);
  if (!pinned?.length) return null;
  return (
    <section aria-label="Pinned" className="mb-2">
      <GroupLabel>
        <PinIcon aria-hidden className="size-3" />
        Pinned
      </GroupLabel>
      <ul className="flex flex-col gap-px">
        {pinned.map((thread) => (
          <ProjectThreadRow
            key={thread._id}
            thread={thread}
            boardThread={boardById.get(thread._id)}
            active={thread._id === activeThreadId}
            activeThreadId={activeThreadId}
            now={now}
            showProject={projects.get(thread.projectId)?.name}
            indent={false}
            onNavigate={onNavigate}
          />
        ))}
      </ul>
    </section>
  );
};

/** Archived threads at the foot of the list, while "Show archived" is on. */
const ArchivedThreads = ({
  projects,
  activeThreadId,
  now,
  onNavigate,
}: {
  projects: Map<Id<"projects">, Doc<"projects">>;
  activeThreadId: Id<"conversations"> | null;
  now: number;
  onNavigate: () => void;
}) => {
  const { results, status } = usePaginatedQuery(
    api.conversations.listMine,
    {},
    { initialNumItems: SEARCH_PAGE },
  );
  const archived = results.filter((thread) => thread.archivedAt !== null);
  if (status === "LoadingFirstPage") return null;
  return (
    <section aria-label="Archived" className="mt-2">
      <GroupLabel count={archived.length}>Archived</GroupLabel>
      {archived.length === 0 ? (
        <EmptyState size="inline">Nothing archived.</EmptyState>
      ) : (
        <ul className="flex flex-col gap-px">
          {archived.map((thread) => (
            <ProjectThreadRow
              key={thread._id}
              thread={thread}
              boardThread={undefined}
              active={thread._id === activeThreadId}
              activeThreadId={activeThreadId}
              now={now}
              showProject={projects.get(thread.projectId)?.name}
              indent={false}
              onNavigate={onNavigate}
            />
          ))}
        </ul>
      )}
    </section>
  );
};

/** ↑/↓ move between thread links, Home/End jump to the ends; Enter opens. */
const moveThreadFocus = (event: KeyboardEvent<HTMLElement>) => {
  if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
  if (event.target instanceof HTMLInputElement) return;
  const links = [
    ...event.currentTarget.querySelectorAll<HTMLElement>(`[${THREAD_LINK}]`),
  ];
  if (links.length === 0) return;
  event.preventDefault();
  const current = links.indexOf(document.activeElement as HTMLElement);
  const next =
    event.key === "Home"
      ? 0
      : event.key === "End"
        ? links.length - 1
        : current === -1
          ? event.key === "ArrowDown"
            ? 0
            : links.length - 1
          : Math.min(
              links.length - 1,
              Math.max(0, current + (event.key === "ArrowDown" ? 1 : -1)),
            );
  links[next]?.focus();
  links[next]?.scrollIntoView({ block: "nearest" });
};

/* ─────────────────────────── sidebar ─────────────────────────── */

const GROUPINGS: { value: SidebarGrouping; label: string }[] = [
  { value: "project", label: "Project" },
  { value: "time", label: "Time" },
];

/** A small icon button next to "Threads": grouping and archived threads. */
const GroupingMenu = () => {
  const grouping = useAgentUiStore((s) => s.sidebarGrouping);
  const setGrouping = useAgentUiStore((s) => s.setSidebarGrouping);
  const showArchived = useAgentUiStore((s) => s.showArchived);
  const setShowArchived = useAgentUiStore((s) => s.setShowArchived);
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label="Filter threads"
              className="text-faint-foreground hover:text-foreground data-[state=open]:bg-muted data-[state=open]:text-foreground size-6 pointer-coarse:size-10 [&_svg]:size-3.5"
            >
              <ListFilterIcon />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>Filter threads</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className="w-44">
        <DropdownMenuLabel className="text-faint-foreground text-[11.5px] font-medium">
          Group by
        </DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={grouping}
          onValueChange={(value) => setGrouping(value as SidebarGrouping)}
        >
          {GROUPINGS.map((option) => (
            <DropdownMenuRadioItem key={option.value} value={option.value}>
              {option.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuCheckboxItem
          checked={showArchived}
          onCheckedChange={(checked) => setShowArchived(checked === true)}
        >
          Show archived
        </DropdownMenuCheckboxItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

interface AgentSidebarProps {
  activeProjectId: Id<"projects"> | null;
  activeThreadId: Id<"conversations"> | null;
  /** Called after following a link (closes the mobile sheet). */
  onNavigate: () => void;
  /** Hides the desktop sidebar; absent in the mobile sheet. */
  onCollapse?: () => void;
}

/**
 * Nav (New thread, Search, Board, Review), then threads by project or by
 * time with live state, then the account row with theme and Settings.
 */
export const AgentSidebar = ({
  activeProjectId,
  activeThreadId,
  onNavigate,
  onCollapse,
}: AgentSidebarProps) => {
  const router = useRouter();
  const pathname = usePathname();
  const isDesktop = useIsDesktop();
  const projects = useQuery(api.projects.get);
  const board = useThreadBoard();
  const grouping = useAgentUiStore((s) => s.sidebarGrouping);
  const expandedProjects = useAgentUiStore((s) => s.expandedProjects);
  const showArchived = useAgentUiStore((s) => s.showArchived);
  const [searching, setSearching] = useState(false);
  const [search, setSearch] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const now = useNow();

  // The collapsed rail's Search opens the sidebar straight into search.
  useEffect(() => {
    const open = () => setSearching(true);
    window.addEventListener(OPEN_SEARCH_EVENT, open);
    return () => window.removeEventListener(OPEN_SEARCH_EVENT, open);
  }, []);

  const projectsById = useMemo(
    () => new Map((projects ?? []).map((p) => [p._id, p])),
    [projects],
  );
  const boardById = useMemo(
    () => new Map((board ?? []).map((t) => [t._id, t])),
    [board],
  );
  const reviewCount =
    board?.filter((t) => t.state === "review" || t.state === "needs_you")
      .length ?? 0;

  const newThreadProject = activeProjectId ?? projects?.[0]?._id;
  const query = search.trim();
  const onBoard = pathname === "/agent" || pathname === "/agent/board";

  const closeSearch = () => {
    setSearch("");
    setSearching(false);
  };

  const openReview = () => {
    if (activeThreadId) {
      openOverview("changes", isDesktop);
      onNavigate();
    } else {
      router.push("/agent?status=review");
      onNavigate();
    }
  };

  return (
    <div className="bg-sidebar text-sidebar-foreground flex h-full min-h-0 flex-col">
      <div className="flex h-11 shrink-0 items-center gap-1 px-3">
        <Link
          href={DASHBOARD_HREF}
          aria-label="All projects"
          className="focus-visible:outline-ring -ml-1 flex items-center gap-2 rounded-md px-1 py-1 focus-visible:outline-2"
        >
          <LogoMark className="size-4.5" />
          <span className="font-display text-[15px] font-bold tracking-[-0.03em]">
            flint
          </span>
        </Link>
        <span className="flex-1" />
        {onCollapse && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Hide sidebar"
                className="text-muted-foreground"
                onClick={onCollapse}
              >
                <PanelLeftCloseIcon />
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              Hide sidebar <CommandKbd id="agentLayout.toggleSidebar" />
            </TooltipContent>
          </Tooltip>
        )}
      </div>

      <nav
        aria-label="Agent"
        className="flex shrink-0 flex-col gap-px px-2 pb-3"
      >
        <NavRow
          icon={<SquarePenIcon />}
          label={newThreadProject ? "New thread" : "New project"}
          href={newThreadProject ? agentHref(newThreadProject) : DASHBOARD_HREF}
          active={Boolean(activeProjectId && !activeThreadId)}
          onClick={onNavigate}
          trailing={
            <CommandKbd
              id="agentLayout.newThread"
              className="opacity-0 transition-opacity duration-(--duration-fast) group-hover/nav:opacity-70 group-focus-visible/nav:opacity-70"
            />
          }
        />
        {searching ? (
          <label className="bg-muted flex h-8 items-center gap-2.5 rounded-md px-2 pointer-coarse:h-10">
            <SearchIcon
              aria-hidden
              className="text-muted-foreground size-4 shrink-0"
            />
            <span className="sr-only">Search threads</span>
            <input
              ref={searchRef}
              autoFocus
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              onKeyDown={(event) => event.key === "Escape" && closeSearch()}
              placeholder="Search threads"
              className="placeholder:text-faint-foreground min-w-0 flex-1 bg-transparent text-[13.5px] outline-none [&::-webkit-search-cancel-button]:hidden"
            />
            <button
              type="button"
              aria-label="Close search"
              onClick={closeSearch}
              className="text-muted-foreground hover:text-foreground focus-visible:outline-ring rounded-sm focus-visible:outline-2"
            >
              <XIcon className="size-3.5" />
            </button>
          </label>
        ) : (
          <NavRow
            icon={<SearchIcon />}
            label="Search"
            onClick={() => setSearching(true)}
          />
        )}
        <NavRow
          icon={<LayoutGridIcon />}
          label="Board"
          href="/agent"
          active={onBoard}
          onClick={onNavigate}
        />
        <NavRow
          icon={<FileDiffIcon />}
          label="Review"
          onClick={openReview}
          trailing={
            reviewCount > 0 ? (
              <span className="text-faint-foreground font-mono text-[11px] tabular-nums">
                {reviewCount}
              </span>
            ) : undefined
          }
        />
      </nav>

      <div className="flex h-7 shrink-0 items-center gap-1 pr-3 pl-4">
        <span className="text-faint-foreground text-[11.5px] font-medium">
          {query ? "Results" : "Threads"}
        </span>
        <span className="flex-1" />
        {!query && <GroupingMenu />}
      </div>

      <div
        aria-label="Threads"
        role="region"
        onKeyDown={moveThreadFocus}
        className="min-h-0 flex-1 overflow-y-auto px-2 pb-3"
      >
        {projects === undefined || board === undefined ? (
          <div className="flex flex-col gap-px pt-7" aria-hidden>
            {["w-2/3", "w-1/2", "w-3/5", "w-2/5"].map((width) => (
              <div
                key={width}
                className="flex h-11 items-start gap-2.5 px-2 py-1"
              >
                <Skeleton className="mt-0.5 size-3.5 rounded-full" />
                <div className="flex flex-1 flex-col gap-1.5 pt-0.5">
                  <Skeleton className={cn("h-3", width)} />
                  <Skeleton className="h-2.5 w-1/3" />
                </div>
              </div>
            ))}
          </div>
        ) : query ? (
          <SearchResults
            search={query}
            projects={projects}
            boardById={boardById}
            activeThreadId={activeThreadId}
            now={now}
            onNavigate={onNavigate}
          />
        ) : projects.length === 0 ? (
          <EmptyState
            size="inline"
            icon={FolderIcon}
            action={
              <Button asChild variant="outline" size="xs" onClick={onNavigate}>
                <Link href={DASHBOARD_HREF}>New project</Link>
              </Button>
            }
          >
            Threads live in projects. Create one to start.
          </EmptyState>
        ) : (
          <>
            <PinnedThreads
              projects={projectsById}
              boardById={boardById}
              activeThreadId={activeThreadId}
              now={now}
              onNavigate={onNavigate}
            />
            {grouping === "time" ? (
              <ByTime
                board={board}
                projects={projectsById}
                activeThreadId={activeThreadId}
                now={now}
                onNavigate={onNavigate}
              />
            ) : (
              <ul className="flex flex-col gap-px">
                {projects.map((project, index) => (
                  <ProjectGroup
                    key={project._id}
                    project={project}
                    active={project._id === activeProjectId}
                    expanded={
                      expandedProjects[project._id] ??
                      (activeProjectId
                        ? project._id === activeProjectId
                        : index < 3)
                    }
                    boardById={boardById}
                    activeThreadId={activeThreadId}
                    now={now}
                    onNavigate={onNavigate}
                  />
                ))}
              </ul>
            )}
            {showArchived && (
              <ArchivedThreads
                projects={projectsById}
                activeThreadId={activeThreadId}
                now={now}
                onNavigate={onNavigate}
              />
            )}
          </>
        )}
      </div>

      <SidebarUserRow />
    </div>
  );
};

/* ─────────────────────────── collapsed rail ─────────────────────────── */

const RailButton = ({
  label,
  shortcut,
  active,
  href,
  onClick,
  children,
}: {
  label: string;
  shortcut?: string;
  active?: boolean;
  href?: string;
  onClick?: () => void;
  children: ReactNode;
}) => (
  <Tooltip>
    <TooltipTrigger asChild>
      <Button
        asChild={Boolean(href)}
        type={href ? undefined : "button"}
        variant="ghost"
        size="icon-sm"
        aria-label={label}
        aria-current={active ? "page" : undefined}
        onClick={onClick}
        className={cn(
          "size-8 [&_svg.lucide]:size-4",
          active
            ? "bg-muted text-foreground"
            : "text-muted-foreground hover:text-foreground",
        )}
      >
        {href ? <Link href={href}>{children}</Link> : children}
      </Button>
    </TooltipTrigger>
    <TooltipContent side="right">
      {label}
      {shortcut && <Kbd>{shortcut}</Kbd>}
    </TooltipContent>
  </Tooltip>
);

/**
 * The desktop sidebar folded to a 48px rail: the same nav as icons with
 * tooltips, so New thread, Search, Board and Review stay one click away.
 */
export const AgentSidebarRail = ({
  activeProjectId,
  activeThreadId,
  onExpand,
}: {
  activeProjectId: Id<"projects"> | null;
  activeThreadId: Id<"conversations"> | null;
  onExpand: () => void;
}) => {
  const router = useRouter();
  const pathname = usePathname();
  const projects = useQuery(api.projects.get);
  const board = useThreadBoard();
  const newThreadProject = activeProjectId ?? projects?.[0]?._id;
  const reviewCount =
    board?.filter((t) => t.state === "review" || t.state === "needs_you")
      .length ?? 0;

  return (
    <div className="bg-sidebar text-sidebar-foreground flex h-full w-12 flex-col items-center gap-1 py-2">
      <Link
        href={DASHBOARD_HREF}
        aria-label="All projects"
        className="focus-visible:outline-ring mb-1 flex size-8 items-center justify-center rounded-md focus-visible:outline-2"
      >
        <LogoMark className="size-4.5" />
      </Link>
      <RailButton label="Show sidebar" shortcut="⌘B" onClick={onExpand}>
        <PanelLeftOpenIcon />
      </RailButton>
      <span aria-hidden className="bg-border my-1 h-px w-5" />
      <RailButton
        label={newThreadProject ? "New thread" : "New project"}
        shortcut={newThreadProject ? "⌘⇧O" : undefined}
        href={newThreadProject ? agentHref(newThreadProject) : DASHBOARD_HREF}
        active={Boolean(activeProjectId && !activeThreadId)}
      >
        <SquarePenIcon />
      </RailButton>
      <RailButton
        label="Search threads"
        onClick={() => {
          onExpand();
          requestAnimationFrame(() =>
            window.dispatchEvent(new Event(OPEN_SEARCH_EVENT)),
          );
        }}
      >
        <SearchIcon />
      </RailButton>
      <RailButton
        label="Board"
        href="/agent"
        active={pathname === "/agent" || pathname === "/agent/board"}
      >
        <LayoutGridIcon />
      </RailButton>
      <RailButton
        label={reviewCount > 0 ? `Review · ${reviewCount} waiting` : "Review"}
        onClick={() =>
          activeThreadId
            ? openOverview("changes", true)
            : router.push("/agent?status=review")
        }
      >
        <span className="relative">
          <FileDiffIcon />
          {reviewCount > 0 && (
            <span
              aria-hidden
              className="bg-foreground ring-sidebar absolute -top-0.5 -right-0.5 size-1.5 rounded-full ring-2"
            />
          )}
        </span>
      </RailButton>
      <span className="flex-1" />
      <div className="flex size-8 items-center justify-center">
        <UserMenu />
      </div>
    </div>
  );
};
