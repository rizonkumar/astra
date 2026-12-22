"use client";

import { usePaginatedQuery, useQuery } from "convex/react";
import { PinIcon, SearchIcon } from "lucide-react";
import { useMemo } from "react";
import { EmptyState } from "@/components/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { usePeople } from "@/features/members/hooks/use-people";
import { api } from "../../../../../convex/_generated/api";
import type { Doc, Id } from "../../../../../convex/_generated/dataModel";
import { type BoardThread } from "../../lib/thread-state";
import { useAgentUiStore } from "../../store/use-agent-ui-store";
import { GroupLabel } from "./primitives";
import { ProjectThreadRow } from "./project-thread-list";

const SEARCH_PAGE = 100;

/** The user's threads across projects, newest first, in pages of `SEARCH_PAGE`. */
const useAllThreads = () =>
  usePaginatedQuery(
    api.conversations.listMine,
    {},
    { initialNumItems: SEARCH_PAGE },
  );

/**
 * Shown while older threads exist beyond what is loaded, so a list built
 * from the loaded pages never looks complete when it isn't.
 */
const LoadOlder = ({
  status,
  onLoad,
}: {
  status: "CanLoadMore" | "LoadingMore" | "LoadingFirstPage" | "Exhausted";
  onLoad: () => void;
}) =>
  status === "CanLoadMore" || status === "LoadingMore" ? (
    <button
      type="button"
      disabled={status === "LoadingMore"}
      onClick={onLoad}
      className="text-faint-foreground hover:text-foreground focus-visible:outline-ring h-7 w-full rounded-md px-2 text-left text-xs focus-visible:outline-2 pointer-coarse:h-10"
    >
      {status === "LoadingMore" ? "Loading…" : "Search older threads"}
    </button>
  ) : null;

/** Flat list of the user's threads matching the search, across projects. */
export const SearchResults = ({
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
  const { results, status, loadMore } = useAllThreads();
  const names = useMemo(
    () => new Map(projects.map((p) => [p._id, p.name])),
    [projects],
  );
  const showArchived = useAgentUiStore((s) => s.showArchived);
  const matches = useMemo(() => {
    const needle = search.toLowerCase();
    return results.filter(
      (thread) =>
        (showArchived || thread.archivedAt === null) &&
        (thread.title.toLowerCase().includes(needle) ||
          names.get(thread.projectId)?.toLowerCase().includes(needle)),
    );
  }, [results, search, showArchived, names]);

  if (status === "LoadingFirstPage") {
    return <Skeleton className="mx-2 h-3 w-3/4" />;
  }
  if (matches.length === 0) {
    return (
      <>
        <EmptyState size="inline" icon={SearchIcon}>
          No threads match “{search}”.
        </EmptyState>
        <LoadOlder status={status} onLoad={() => loadMore(SEARCH_PAGE)} />
      </>
    );
  }
  return (
    <>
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
      <LoadOlder status={status} onLoad={() => loadMore(SEARCH_PAGE)} />
    </>
  );
};

/** Pinned threads, above either grouping; nothing when none are pinned. */
export const PinnedThreads = ({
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

const OTHERS_SHOWN = 6;

/**
 * The open project's threads that other people started. The list by time
 * holds the reader's own, so without this they would be out of reach there.
 */
export const OthersThreads = ({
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
  const { people, authorOf } = usePeople(projectId);
  const { results, status, loadMore } = usePaginatedQuery(
    api.conversations.listByProject,
    // Someone is in it besides the reader.
    people?.members.length ? { projectId, fromOthers: true } : "skip",
    { initialNumItems: OTHERS_SHOWN },
  );
  const threads = results.filter((thread) => thread.archivedAt === null);
  if (threads.length === 0) return null;
  return (
    <section aria-label="From others in this project" className="mb-2">
      <GroupLabel>From others in this project</GroupLabel>
      <ul className="flex flex-col gap-px">
        {threads.map((thread) => (
          <ProjectThreadRow
            key={thread._id}
            thread={thread}
            boardThread={undefined}
            active={thread._id === activeThreadId}
            activeThreadId={activeThreadId}
            now={now}
            author={authorOf({ userId: thread.startedBy ?? undefined })}
            canManage={people?.role === "owner"}
            indent={false}
            onNavigate={onNavigate}
          />
        ))}
      </ul>
      {(status === "CanLoadMore" || status === "LoadingMore") && (
        <button
          type="button"
          disabled={status === "LoadingMore"}
          onClick={() => loadMore(OTHERS_SHOWN * 2)}
          className="text-faint-foreground hover:text-foreground focus-visible:outline-ring h-7 w-full rounded-md px-2 text-left text-xs focus-visible:outline-2 pointer-coarse:h-10"
        >
          {status === "LoadingMore" ? "Loading…" : "Show more"}
        </button>
      )}
    </section>
  );
};

/** Archived threads at the foot of the list, while "Show archived" is on. */
export const ArchivedThreads = ({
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
  const { results, status, loadMore } = useAllThreads();
  const archived = useMemo(
    () => results.filter((thread) => thread.archivedAt !== null),
    [results],
  );
  if (status === "LoadingFirstPage") return null;
  return (
    <section aria-label="Archived" className="mt-2">
      <GroupLabel count={archived.length}>Archived</GroupLabel>
      {archived.length === 0 ? (
        status === "Exhausted" && (
          <EmptyState size="inline">Nothing archived.</EmptyState>
        )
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
      <LoadOlder status={status} onLoad={() => loadMore(SEARCH_PAGE)} />
    </section>
  );
};
