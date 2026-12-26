"use client";

import {
  FileDiffIcon,
  FolderIcon,
  LayoutGridIcon,
  ListFilterIcon,
  PanelLeftCloseIcon,
  SearchIcon,
  SquarePenIcon,
  XIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { isComposingKey } from "@/features/keybindings/use-shortcuts";
import { LogoMark } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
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
import { ActivityNavRow } from "@/features/activity/components/activity-button";
import { CommandKbd } from "@/features/workbench/components/keybinding-kbd";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { syncDrafts } from "@/features/conversations/store/use-draft-store";
import { useStableCallback } from "@/hooks/use-stable-callback";
import { DASHBOARD_HREF } from "@/lib/routes";
import { cn } from "@/lib/utils";
import type { Id } from "../../../../convex/_generated/dataModel";
import { useIsDesktop } from "../hooks/use-media-query";
import { useNow } from "../hooks/use-now";
import {
  useThreadGroupActions,
  type GroupAction,
} from "../hooks/use-thread-group-actions";
import { focusNewThread } from "../lib/focus-new-thread";
import { agentHref } from "../lib/routes";
import { useNavSummary } from "../hooks/use-nav-summary";
import {
  openOverview,
  useAgentUiStore,
  type SidebarGrouping,
} from "../store/use-agent-ui-store";
import { SidebarUserRow } from "./sidebar-user-row";
import { NavRow } from "./sidebar/primitives";
import { ProjectGroup } from "./sidebar/project-thread-list";
import { ByTime } from "./sidebar/time-thread-list";
import {
  ArchivedThreads,
  OthersThreads,
  PinnedThreads,
  SearchResults,
} from "./sidebar/thread-sections";
import {
  ThreadSelectionBar,
  ThreadSelectionProvider,
  useThreadSelectionState,
} from "./sidebar/thread-selection";

/** With no project open, the first few projects start expanded. */
const EXPANDED_BY_DEFAULT = 3;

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
 * Nav (New thread, Search, Board, Activity, Review), then threads by project or by
 * time with live state, then the account row with theme and Settings.
 */
export const AgentSidebar = memo(function AgentSidebar({
  activeProjectId,
  activeThreadId,
  onNavigate,
  onCollapse,
}: AgentSidebarProps) {
  const router = useRouter();
  const pathname = usePathname();
  const isDesktop = useIsDesktop();
  const { projects, board, newThreadProject, newThreadHref, reviewCount } =
    useNavSummary(activeProjectId);
  const grouping = useAgentUiStore((s) => s.sidebarGrouping);
  const expandedProjects = useAgentUiStore((s) => s.expandedProjects);
  const showArchived = useAgentUiStore((s) => s.showArchived);
  // The collapsed rail's Search opens the sidebar straight into search: it
  // leaves a request in the store, read here once when the sidebar mounts.
  const [searching, setSearching] = useState(
    () => useAgentUiStore.getState().searchRequested,
  );
  const clearSearchRequest = useAgentUiStore(
    (s) => s.clearSidebarSearchRequest,
  );
  useEffect(() => {
    clearSearchRequest();
  }, [clearSearchRequest]);
  const [search, setSearch] = useState("");
  const now = useNow();
  // Rows mark the threads with a draft; the Board has no composer to read them.
  useEffect(() => syncDrafts(), []);

  const regionRef = useRef<HTMLDivElement>(null);
  const changeGroup = useThreadGroupActions();
  // Stable: the rows read it through the selection.
  const handleGroupAction = useStableCallback(
    async (action: GroupAction, ids: Id<"conversations">[]) => {
      const changed = await changeGroup(action, ids);
      // Leave the open thread only once it is gone from the lists.
      if (
        (action === "archive" || action === "delete") &&
        activeProjectId &&
        activeThreadId &&
        changed.includes(activeThreadId)
      ) {
        router.replace(agentHref(activeProjectId));
      }
    },
  );
  const { selection, handleKeyDown, showsBar, bar } = useThreadSelectionState({
    regionRef,
    activeThreadId,
    onAction: handleGroupAction,
  });

  const projectsById = useMemo(
    () => new Map((projects ?? []).map((p) => [p._id, p])),
    [projects],
  );
  const boardById = useMemo(
    () => new Map((board ?? []).map((t) => [t._id, t])),
    [board],
  );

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

  let threadList: ReactNode = null;
  if (projects === undefined || board === undefined) {
    threadList = (
      <div className="flex flex-col gap-px pt-7" aria-hidden>
        {["w-2/3", "w-1/2", "w-3/5", "w-2/5"].map((width) => (
          <div key={width} className="flex h-11 items-start gap-2.5 px-2 py-1">
            <Skeleton className="mt-0.5 size-3.5 rounded-full" />
            <div className="flex flex-1 flex-col gap-1.5 pt-0.5">
              <Skeleton className={cn("h-3", width)} />
              <Skeleton className="h-2.5 w-1/3" />
            </div>
          </div>
        ))}
      </div>
    );
  } else if (query) {
    threadList = (
      <SearchResults
        search={query}
        projects={projects}
        boardById={boardById}
        activeThreadId={activeThreadId}
        now={now}
        onNavigate={onNavigate}
      />
    );
  } else if (projects.length === 0) {
    threadList = (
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
    );
  } else {
    threadList = (
      <>
        <PinnedThreads
          projects={projectsById}
          boardById={boardById}
          activeThreadId={activeThreadId}
          now={now}
          onNavigate={onNavigate}
        />
        {grouping === "time" && activeProjectId && (
          <OthersThreads
            projectId={activeProjectId}
            activeThreadId={activeThreadId}
            now={now}
            onNavigate={onNavigate}
          />
        )}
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
                    : index < EXPANDED_BY_DEFAULT)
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
    );
  }
  return (
    <div className="bg-sidebar text-sidebar-foreground flex h-full min-h-0 flex-col">
      <div className="flex h-11 shrink-0 items-center gap-1 px-3">
        <Link
          href={DASHBOARD_HREF}
          aria-label="Flint, all projects"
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
                data-sidebar-toggle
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
          href={newThreadHref}
          active={Boolean(activeProjectId && !activeThreadId)}
          onClick={() => {
            onNavigate();
            focusNewThread(newThreadHref);
          }}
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
              autoFocus
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              onKeyDown={(event) => {
                if (isComposingKey(event.nativeEvent)) return;
                if (event.key === "Escape") closeSearch();
              }}
              placeholder="Search threads"
              className="placeholder:text-faint-foreground min-w-0 flex-1 bg-transparent text-[13.5px] outline-none [&::-webkit-search-cancel-button]:hidden"
            />
            <button
              type="button"
              title="Close search"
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
        <ActivityNavRow onNavigate={onNavigate} />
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

      <div className="flex h-7 shrink-0 items-center gap-1 pr-3 pl-4 pointer-coarse:h-10">
        {showsBar ? (
          <ThreadSelectionBar {...bar} />
        ) : (
          <>
            <span className="text-faint-foreground text-[11.5px] font-medium">
              {query ? "Results" : "Threads"}
            </span>
            <span className="flex-1" />
            {!query && <GroupingMenu />}
          </>
        )}
        <p role="status" className="sr-only">
          {showsBar && `${bar.count} selected`}
        </p>
      </div>

      <div
        ref={regionRef}
        aria-label="Threads"
        role="region"
        onKeyDown={handleKeyDown}
        className="min-h-0 flex-1 overflow-y-auto px-2 pb-3"
      >
        <ThreadSelectionProvider value={selection}>
          {threadList}
        </ThreadSelectionProvider>
      </div>

      <SidebarUserRow />
    </div>
  );
});
