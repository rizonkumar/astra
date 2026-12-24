"use client";

import { usePaginatedQuery, useQuery } from "convex/react";
import { PinIcon, SearchIcon } from "lucide-react";
import Link from "next/link";
import { useMemo } from "react";
import { EmptyState } from "@/components/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { usePeople } from "@/features/members/hooks/use-people";
import { cn } from "@/lib/utils";
import { api } from "../../../../../convex/_generated/api";
import type { Doc, Id } from "../../../../../convex/_generated/dataModel";
import {
  usePinnedDetails,
  useThreadDetails,
} from "../../hooks/use-thread-details";
import { useThreadSearch } from "../../hooks/use-thread-search";
import { noMatchText, PARTIAL_MATCHES_TEXT } from "../../lib/search-text";
import { agentHref } from "../../lib/routes";
import { type BoardThread } from "../../lib/thread-state";
import { useAgentUiStore } from "../../store/use-agent-ui-store";
import { SearchSnippetText } from "../search-snippet";
import { GroupLabel, rowBase, rowIdle, THREAD_LINK } from "./primitives";
import { ProjectThreadRow } from "./project-thread-list";

const SEARCH_PAGE = 100;

/** The Board holds the reader's own threads that aren't archived. */
const NOT_ON_BOARD: ReadonlyMap<string, BoardThread> = new Map();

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

/** Threads where the words were said, each opening at that message. */
const MessageResults = ({
  search: { results, loading, partial },
  showArchived,
  onNavigate,
}: {
  search: ReturnType<typeof useThreadSearch>;
  showArchived: boolean;
  onNavigate: () => void;
}) => {
  const shown = results.filter((match) => showArchived || !match.archived);
  if (shown.length === 0) {
    return loading ? (
      <div role="status" aria-label="Searching messages" className="px-2 pt-3">
        <Skeleton className="h-3 w-2/3" />
      </div>
    ) : null;
  }
  return (
    <section aria-label="In messages" aria-busy={loading} className="pt-2">
      <GroupLabel>In messages</GroupLabel>
      <ul className="flex flex-col gap-px">
        {shown.map((match) => (
          <li key={match.messageId}>
            <Link
              href={agentHref(match.projectId, {
                thread: match.conversationId,
                message: match.messageId,
              })}
              onClick={onNavigate}
              title={`${match.title} · ${match.projectName}`}
              {...{ [THREAD_LINK]: "" }}
              className={cn(
                rowBase,
                rowIdle,
                "flex-col items-stretch px-2 py-1",
              )}
            >
              <span className="text-foreground/85 truncate text-[13px] leading-[18px] font-medium">
                {match.title}
                <span className="text-faint-foreground font-normal">
                  {" "}
                  · {match.projectName}
                </span>
              </span>
              <span className="text-faint-foreground line-clamp-2 text-[11.5px] leading-4 break-words">
                <SearchSnippetText {...match.snippet} />
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {partial && (
        <p className="text-faint-foreground px-2 pt-1 text-[11.5px]">
          {PARTIAL_MATCHES_TEXT}
        </p>
      )}
    </section>
  );
};

/**
 * The search's results across projects: threads whose title or project
 * matches, then threads where the words were said.
 */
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
  const details = useThreadDetails(matches, boardById);
  const said = useThreadSearch(search);
  const saidShown = said.results.some(
    (match) => showArchived || !match.archived,
  );

  if (status === "LoadingFirstPage") {
    return <Skeleton className="mx-2 h-3 w-3/4" />;
  }
  if (matches.length === 0) {
    return (
      <>
        {!said.loading && !saidShown && (
          <EmptyState size="inline" icon={SearchIcon}>
            {said.partial
              ? noMatchText(search, true)
              : `No threads match “${search}”.`}
          </EmptyState>
        )}
        <LoadOlder status={status} onLoad={() => loadMore(SEARCH_PAGE)} />
        <MessageResults
          search={said}
          showArchived={showArchived}
          onNavigate={onNavigate}
        />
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
            detail={details.get(thread._id)}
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
      <MessageResults
        search={said}
        showArchived={showArchived}
        onNavigate={onNavigate}
      />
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
  const details = usePinnedDetails(pinned, boardById);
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
            detail={details.get(thread._id)}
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
  const threads = useMemo(
    () => results.filter((thread) => thread.archivedAt === null),
    [results],
  );
  const details = useThreadDetails(threads, NOT_ON_BOARD);
  if (threads.length === 0) return null;
  return (
    <section aria-label="From others in this project" className="mb-2">
      <GroupLabel>From others in this project</GroupLabel>
      <ul className="flex flex-col gap-px">
        {threads.map((thread) => (
          <ProjectThreadRow
            key={thread._id}
            thread={thread}
            detail={details.get(thread._id)}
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
  const details = useThreadDetails(archived, NOT_ON_BOARD);
  if (status === "LoadingFirstPage") return null;
  return (
    <section aria-label="Archived" className="mt-2">
      <GroupLabel count={archived.length}>Archived</GroupLabel>
      {archived.length === 0 ? (
        status === "Exhausted" && (
          <EmptyState size="inline">
            Nothing archived. A thread&apos;s menu has Archive, to put it away
            here.
          </EmptyState>
        )
      ) : (
        <ul className="flex flex-col gap-px">
          {archived.map((thread) => (
            <ProjectThreadRow
              key={thread._id}
              thread={thread}
              detail={details.get(thread._id)}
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
