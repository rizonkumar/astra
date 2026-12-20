"use client";

import { usePaginatedQuery, useQuery } from "convex/react";
import {
  ChevronRightIcon,
  FolderIcon,
  PanelLeftCloseIcon,
  PlusIcon,
  SearchIcon,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { LogoMark } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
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
import { useNow } from "../hooks/use-now";
import { shortRelativeTime } from "../lib/relative-time";
import { agentHref } from "../lib/routes";
import { useAgentUiStore } from "../store/use-agent-ui-store";

const THREADS_PER_PROJECT = 6;
const SEARCH_PAGE = 100;

const STATUS_TEXT: Record<NonNullable<ThreadSummary["status"]>, string> = {
  processing: "Running",
  completed: "Done",
  failed: "Failed",
  cancelled: "Stopped",
};

const DOT: Record<NonNullable<ThreadSummary["status"]>, string> = {
  processing: "bg-ai motion-safe:animate-pulse",
  completed: "bg-faint-foreground/70",
  failed: "bg-destructive",
  cancelled: "border-faint-foreground border bg-transparent",
};

/** Status dot under the folder icon: running (tide), done, failed, stopped. */
const ThreadStatus = ({ status }: { status: ThreadSummary["status"] }) => (
  <span
    className="flex size-3.5 shrink-0 items-center justify-center"
    title={status ? STATUS_TEXT[status] : undefined}
  >
    <span
      aria-hidden
      className={cn(
        "size-1.5 rounded-full",
        status ? DOT[status] : "bg-faint-foreground/40",
      )}
    />
    {status && <span className="sr-only">{STATUS_TEXT[status]}</span>}
  </span>
);

const ThreadRow = ({
  thread,
  active,
  now,
  showProject,
  onNavigate,
}: {
  thread: ThreadSummary;
  active: boolean;
  now: number;
  showProject?: string;
  onNavigate: () => void;
}) => (
  <li>
    <Link
      href={agentHref(thread.projectId, { thread: thread._id })}
      aria-current={active ? "page" : undefined}
      onClick={onNavigate}
      className={cn(
        "hover:bg-muted focus-visible:outline-ring flex h-7 min-w-0 items-center gap-1.5 rounded-sm pr-2 pl-[26px] text-[13px] transition-colors duration-(--duration-fast) focus-visible:outline-2 focus-visible:-outline-offset-2 pointer-coarse:h-10",
        active
          ? "bg-muted text-foreground keel-left"
          : "text-muted-foreground hover:text-foreground",
      )}
    >
      <ThreadStatus status={thread.status} />
      <span className="min-w-0 flex-1 truncate">
        {thread.title}
        {showProject && (
          <span className="text-faint-foreground"> · {showProject}</span>
        )}
      </span>
      <time
        dateTime={new Date(thread.updatedAt).toISOString()}
        className="text-faint-foreground w-8 shrink-0 text-right font-mono text-[11px] tabular-nums"
      >
        {shortRelativeTime(thread.updatedAt, now)}
      </time>
    </Link>
  </li>
);

const ProjectThreads = ({
  projectId,
  activeThreadId,
  now,
  onNavigate,
}: {
  projectId: Id<"projects">;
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
      <div className="flex flex-col gap-1.5 py-1.5 pr-2 pl-[46px]" aria-hidden>
        <Skeleton className="h-3 w-4/5" />
        <Skeleton className="h-3 w-3/5" />
      </div>
    );
  }

  return (
    <ul className="flex flex-col">
      {results.length === 0 && (
        <li className="text-faint-foreground flex h-7 items-center pl-[46px] text-xs">
          No threads yet
        </li>
      )}
      {results.map((thread) => (
        <ThreadRow
          key={thread._id}
          thread={thread}
          active={thread._id === activeThreadId}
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
            className="text-muted-foreground hover:text-foreground focus-visible:outline-ring h-7 w-full rounded-sm pl-[46px] text-left text-xs focus-visible:outline-2 pointer-coarse:h-10"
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
  activeThreadId,
  now,
  onNavigate,
}: {
  project: Doc<"projects">;
  expanded: boolean;
  active: boolean;
  activeThreadId: Id<"conversations"> | null;
  now: number;
  onNavigate: () => void;
}) => {
  const setProjectExpanded = useAgentUiStore((s) => s.setProjectExpanded);

  return (
    <li className="flex flex-col">
      <div className="group/project flex items-center">
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setProjectExpanded(project._id, !expanded)}
          className={cn(
            "hover:bg-muted focus-visible:outline-ring flex h-7 min-w-0 flex-1 items-center gap-1.5 rounded-sm px-1.5 text-left text-[13px] font-medium transition-colors duration-(--duration-fast) focus-visible:outline-2 focus-visible:-outline-offset-2 pointer-coarse:h-10",
            active ? "text-foreground" : "text-muted-foreground",
          )}
        >
          <ChevronRightIcon
            aria-hidden
            className={cn(
              "size-3.5 shrink-0 transition-transform duration-(--duration-fast)",
              expanded && "rotate-90",
            )}
          />
          <FolderIcon aria-hidden className="size-3.5 shrink-0" />
          <span className="truncate">{project.name}</span>
        </button>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              asChild
              variant="ghost"
              size="icon-xs"
              className="opacity-0 group-focus-within/project:opacity-100 group-hover/project:opacity-100 pointer-coarse:opacity-100"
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
          activeThreadId={activeThreadId}
          now={now}
          onNavigate={onNavigate}
        />
      )}
    </li>
  );
};

/** Flat list of the user's threads matching the search, across projects. */
const SearchResults = ({
  search,
  projects,
  activeThreadId,
  now,
  onNavigate,
}: {
  search: string;
  projects: Doc<"projects">[];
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
    <ul aria-label="Matching threads" className="flex flex-col">
      {matches.length === 0 && (
        <li className="text-muted-foreground px-2 py-1 text-xs">
          No threads match “{search}”
        </li>
      )}
      {matches.map((thread) => (
        <ThreadRow
          key={thread._id}
          thread={thread}
          active={thread._id === activeThreadId}
          now={now}
          showProject={names.get(thread.projectId)}
          onNavigate={onNavigate}
        />
      ))}
    </ul>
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
 * Projects → threads, with status, relative times and search. The active
 * thread carries the keel.
 */
export const AgentSidebar = ({
  activeProjectId,
  activeThreadId,
  onNavigate,
  onCollapse,
}: AgentSidebarProps) => {
  const projects = useQuery(api.projects.get);
  const expandedProjects = useAgentUiStore((s) => s.expandedProjects);
  const [search, setSearch] = useState("");
  const now = useNow();

  const newThreadProject = activeProjectId ?? projects?.[0]?._id;
  const query = search.trim();

  return (
    <div className="bg-sidebar text-sidebar-foreground flex h-full min-h-0 flex-col">
      <div className="flex h-10 shrink-0 items-center gap-1 border-b px-2">
        <Tooltip>
          <TooltipTrigger asChild>
            <Link
              href="/"
              aria-label="All projects"
              className="hover:bg-muted flex size-7 items-center justify-center rounded-sm transition-colors duration-(--duration-fast)"
            >
              <LogoMark className="size-4.5" />
            </Link>
          </TooltipTrigger>
          <TooltipContent>All projects</TooltipContent>
        </Tooltip>
        <span className="label-micro flex-1 pl-1">Threads</span>
        {onCollapse && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Hide sidebar"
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

      <div className="flex shrink-0 flex-col gap-1.5 p-2">
        {newThreadProject ? (
          <Button asChild variant="outline" size="sm" className="justify-start">
            <Link href={agentHref(newThreadProject)} onClick={onNavigate}>
              <PlusIcon />
              <span className="flex-1 text-left">New thread</span>
              <KbdGroup className="hidden pointer-fine:inline-flex">
                <Kbd>⌘</Kbd>
                <Kbd>⇧</Kbd>
                <Kbd>O</Kbd>
              </KbdGroup>
            </Link>
          </Button>
        ) : (
          <Button asChild variant="outline" size="sm">
            <Link href="/">
              <PlusIcon />
              New project
            </Link>
          </Button>
        )}
        <label className="border-input bg-muted/40 focus-within:border-ring flex h-7 items-center gap-1.5 rounded-sm border px-2 pointer-coarse:h-10">
          <SearchIcon aria-hidden className="text-muted-foreground size-3.5" />
          <span className="sr-only">Search threads</span>
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search threads"
            className="placeholder:text-muted-foreground min-w-0 flex-1 bg-transparent text-[13px] outline-none"
          />
        </label>
      </div>

      <nav
        aria-label="Projects and threads"
        className="min-h-0 flex-1 overflow-y-auto px-2 pb-3"
      >
        {projects === undefined ? (
          <div className="flex flex-col gap-2 px-1.5 py-1" aria-hidden>
            <Skeleton className="h-3.5 w-2/3" />
            <Skeleton className="h-3.5 w-1/2" />
          </div>
        ) : query ? (
          <SearchResults
            search={query}
            projects={projects}
            activeThreadId={activeThreadId}
            now={now}
            onNavigate={onNavigate}
          />
        ) : projects.length === 0 ? (
          <p className="text-muted-foreground px-1.5 py-1 text-xs">
            No projects yet.{" "}
            <Link href="/" className="text-primary hover:underline">
              Create one
            </Link>
          </p>
        ) : (
          <ul className="flex flex-col gap-0.5">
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
                activeThreadId={activeThreadId}
                now={now}
                onNavigate={onNavigate}
              />
            ))}
          </ul>
        )}
      </nav>
    </div>
  );
};
