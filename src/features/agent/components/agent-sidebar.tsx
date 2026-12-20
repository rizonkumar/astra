"use client";

import { usePaginatedQuery, useQuery } from "convex/react";
import {
  ChevronRightIcon,
  FileDiffIcon,
  FolderIcon,
  FolderOpenIcon,
  GitBranchIcon,
  LayoutGridIcon,
  ListFilterIcon,
  PanelLeftCloseIcon,
  PlusIcon,
  SearchIcon,
  SquarePenIcon,
  XIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useMemo, useRef, useState, type ReactNode } from "react";

import { LogoMark } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useProjectThreads } from "@/features/conversations/hooks/use-conversations";
import type { ThreadSummary } from "@/features/conversations/types";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import type { Doc, Id } from "../../../../convex/_generated/dataModel";
import { useIsDesktop } from "../hooks/use-media-query";
import { useNow } from "../hooks/use-now";
import { shortRelativeTime, timeBucket } from "../lib/relative-time";
import { agentHref } from "../lib/routes";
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
import { StateLine, StatusGlyph } from "./thread-status";

const THREADS_PER_PROJECT = 6;
const SEARCH_PAGE = 100;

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
    <li>
      <Link
        href={agentHref(thread.projectId, { thread: thread._id })}
        aria-current={active ? "page" : undefined}
        onClick={onNavigate}
        title={thread.title}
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
            <time
              dateTime={new Date(thread.updatedAt).toISOString()}
              className="text-faint-foreground shrink-0 font-mono text-[11px] tabular-nums"
            >
              {shortRelativeTime(thread.updatedAt, now)}
            </time>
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
    </li>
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
      <p className="text-faint-foreground px-2 py-1 text-xs">
        No threads yet. Start one with New thread.
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      {BUCKETS.map((bucket) => {
        const threads = board.filter(
          (thread) => timeBucket(thread.updatedAt, now) === bucket.id,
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
  onNavigate,
}: {
  thread: ThreadSummary;
  boardThread: BoardThread | undefined;
  active: boolean;
  activeThreadId: Id<"conversations"> | null;
  now: number;
  showProject?: string;
  onNavigate: () => void;
}) => {
  const state =
    boardThread?.state ?? (thread.status === "processing" ? "working" : "done");
  const unread = useIsUnread(
    { _id: thread._id, updatedAt: thread.updatedAt, state },
    activeThreadId,
  );
  return (
    <li>
      <Link
        href={agentHref(thread.projectId, { thread: thread._id })}
        aria-current={active ? "page" : undefined}
        onClick={onNavigate}
        title={
          boardThread?.activity
            ? `${thread.title} · ${boardThread.activity}`
            : thread.title
        }
        className={cn(
          rowBase,
          "h-8 gap-2 pr-2 pl-6 text-[13px] pointer-coarse:h-10",
          active ? rowActive : rowIdle,
          unread && !active && "text-foreground",
        )}
      >
        <StatusGlyph state={state} unread={unread} />
        <span className="min-w-0 flex-1 truncate">
          {thread.title}
          {showProject && (
            <span className="text-faint-foreground"> · {showProject}</span>
          )}
        </span>
        <time
          dateTime={new Date(thread.updatedAt).toISOString()}
          className="text-faint-foreground shrink-0 text-right font-mono text-[11px] tabular-nums"
        >
          {shortRelativeTime(thread.updatedAt, now)}
        </time>
      </Link>
    </li>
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
      <div className="flex flex-col gap-2 py-2 pr-2 pl-12" aria-hidden>
        <Skeleton className="h-3 w-4/5" />
        <Skeleton className="h-3 w-3/5" />
      </div>
    );
  }

  return (
    <ul className="flex flex-col gap-px">
      {results.length === 0 && (
        <li className="text-faint-foreground flex h-8 items-center pl-12 text-xs">
          No threads yet
        </li>
      )}
      {results.map((thread) => (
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
            className="text-faint-foreground hover:text-foreground focus-visible:outline-ring h-7 w-full rounded-md pl-12 text-left text-xs focus-visible:outline-2 pointer-coarse:h-10"
          >
            {status === "LoadingMore" ? "Loading…" : "Show more"}
          </button>
        </li>
      )}
    </ul>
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
  const setProjectExpanded = useAgentUiStore((s) => s.setProjectExpanded);
  const Folder = expanded ? FolderOpenIcon : FolderIcon;

  return (
    <li className="flex flex-col">
      <div className="group/project flex items-center">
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
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              asChild
              variant="ghost"
              size="icon-xs"
              className="text-muted-foreground opacity-0 group-focus-within/project:opacity-100 group-hover/project:opacity-100 pointer-coarse:opacity-100"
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
      {expanded && (
        <ProjectThreads
          projectId={project._id}
          boardById={boardById}
          activeThreadId={activeThreadId}
          now={now}
          onNavigate={onNavigate}
        />
      )}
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
  const matches = results.filter(
    (thread) =>
      thread.title.toLowerCase().includes(needle) ||
      names.get(thread.projectId)?.toLowerCase().includes(needle),
  );

  if (status === "LoadingFirstPage") {
    return <Skeleton className="mx-2 h-3 w-3/4" />;
  }
  return (
    <ul aria-label="Matching threads" className="flex flex-col gap-px">
      {matches.length === 0 && (
        <li className="text-muted-foreground px-2 py-1 text-xs">
          No threads match “{search}”
        </li>
      )}
      {matches.map((thread) => (
        <ProjectThreadRow
          key={thread._id}
          thread={thread}
          boardThread={boardById.get(thread._id)}
          active={thread._id === activeThreadId}
          activeThreadId={activeThreadId}
          now={now}
          showProject={names.get(thread.projectId)}
          onNavigate={onNavigate}
        />
      ))}
    </ul>
  );
};

/* ─────────────────────────── sidebar ─────────────────────────── */

const GROUPINGS: { value: SidebarGrouping; label: string }[] = [
  { value: "project", label: "By project" },
  { value: "time", label: "By time" },
];

/** A small icon button next to "Threads" that picks how threads group. */
const GroupingMenu = () => {
  const grouping = useAgentUiStore((s) => s.sidebarGrouping);
  const setGrouping = useAgentUiStore((s) => s.setSidebarGrouping);
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label="Group threads"
              className="text-faint-foreground hover:text-foreground data-[state=open]:bg-muted data-[state=open]:text-foreground size-6 pointer-coarse:size-10 [&_svg]:size-3.5"
            >
              <ListFilterIcon />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>Group threads</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className="w-44">
        <DropdownMenuLabel className="text-faint-foreground text-[11.5px] font-medium">
          Group threads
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
  const [searching, setSearching] = useState(false);
  const [search, setSearch] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const now = useNow();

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
          href="/"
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
              Hide sidebar <Kbd>⌘B</Kbd>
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
          href={newThreadProject ? agentHref(newThreadProject) : "/"}
          active={Boolean(activeProjectId && !activeThreadId)}
          onClick={onNavigate}
          trailing={
            <KbdGroup className="hidden opacity-0 transition-opacity duration-(--duration-fast) group-hover/nav:opacity-70 group-focus-visible/nav:opacity-70 pointer-fine:inline-flex">
              <Kbd>⌘</Kbd>
              <Kbd>⇧</Kbd>
              <Kbd>O</Kbd>
            </KbdGroup>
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
          <p className="text-muted-foreground px-2 py-1 text-xs">
            No projects yet.{" "}
            <Link href="/" className="text-foreground underline">
              Create one
            </Link>
          </p>
        ) : grouping === "time" ? (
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
      </div>

      <SidebarUserRow />
    </div>
  );
};
