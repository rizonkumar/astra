"use client";

import { useQuery } from "convex/react";
import { LayoutGridIcon, ListIcon, PlusIcon, SearchIcon } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { type ReactNode, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { SegmentedControl } from "@/features/conversations/components/segmented-control";
import { DASHBOARD_HREF } from "@/lib/routes";
import { cn } from "@/lib/utils";
import { api } from "../../../../convex/_generated/api";
import { useNow } from "../hooks/use-now";
import { useBoardDetails } from "../hooks/use-thread-details";
import { agentHref } from "../lib/routes";
import {
  columnOf,
  COLUMNS,
  parseStatusFilter,
  useThreadBoard,
} from "../lib/thread-state";
import { useAgentUiStore, type BoardLayout } from "../store/use-agent-ui-store";
import { AgentHeader } from "./agent-header";
import { FilterPill } from "./board/board-filters";
import { BoardLane } from "./board/board-lane";
import { Card, ListRow } from "./board/thread-card";

const LAYOUTS = [
  {
    value: "board" as const,
    label: "Board",
    icon: <LayoutGridIcon aria-hidden />,
  },
  { value: "list" as const, label: "List", icon: <ListIcon aria-hidden /> },
];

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
  // An unknown `?status=` falls back to every thread, not an empty board.
  const status = parseStatusFilter(params.get("status"));
  const now = useNow();

  const projectsById = useMemo(
    () => new Map((projects ?? []).map((p) => [p._id, p])),
    [projects],
  );

  const threads = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return (board ?? []).filter(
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
  }, [board, status, projectFilter, search, projectsById]);

  const details = useBoardDetails(threads);

  const setStatus = (value: string) =>
    router.replace(value === "all" ? "/agent" : `/agent?status=${value}`);

  const newThreadProject = projects?.find(({ role }) => role !== "viewer")?._id;
  const columns = COLUMNS.filter(
    (column) => status === "all" || column.id === status,
  );

  let body: ReactNode = null;
  if (board === undefined || projects === undefined) {
    body = (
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
    );
  } else if (board.length === 0) {
    body = (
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
              newThreadProject ? agentHref(newThreadProject) : DASHBOARD_HREF
            }
          >
            <PlusIcon />
            {newThreadProject ? "New thread" : "Create a project"}
          </Link>
        </Button>
      </div>
    );
  } else if (layout === "board") {
    body = (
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
            <BoardLane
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
                    detail={details.get(thread._id)}
                    project={projectsById.get(thread.projectId)}
                    now={now}
                  />
                ))}
              </ul>
            </BoardLane>
          );
        })}
      </div>
    );
  } else if (threads.length === 0) {
    body = (
      <p className="text-muted-foreground py-6 text-[13px]">
        No threads match these filters.
      </p>
    );
  } else {
    body = (
      <ul className="-mx-3 flex flex-col">
        {threads.map((thread) => (
          <ListRow
            key={thread._id}
            thread={thread}
            detail={details.get(thread._id)}
            project={projectsById.get(thread.projectId)}
            now={now}
          />
        ))}
      </ul>
    );
  }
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

          {body}
        </div>
      </main>
    </>
  );
};
