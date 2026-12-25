"use client";

import {
  CircleCheckIcon,
  CodeXmlIcon,
  DownloadIcon,
  EllipsisIcon,
  FolderIcon,
  FolderOpenIcon,
  PencilIcon,
  Trash2Icon,
  PlusIcon,
  SquarePenIcon,
} from "lucide-react";
import { useConvex } from "convex/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { memo, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { DraftMark } from "@/features/conversations/components/draft-mark";
import { useProjectThreads } from "@/features/conversations/hooks/use-conversations";
import type { ThreadSummary } from "@/features/conversations/types";
import { downloadZipWithToast } from "@/features/folder-sync/lib/download-zip";
import { usePeople } from "@/features/members/hooks/use-people";
import { DeleteProjectDialog } from "@/features/projects/components/delete-project-dialog";
import { RenameProjectDialog } from "@/features/projects/components/rename-project-dialog";
import { keepMovedFocus } from "@/lib/keep-moved-focus";
import { cn } from "@/lib/utils";

import type { ProjectView } from "../../../../../convex/projects";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { useThreadDetails } from "../../hooks/use-thread-details";
import { focusNewThread } from "../../lib/focus-new-thread";
import { agentHref, editorHref } from "../../lib/routes";
import {
  showsUnread,
  fallbackThreadState,
  settleOption,
  useIsUnread,
  useLiveThread,
  type BoardThread,
} from "../../lib/thread-state";
import { useAgentUiStore } from "../../store/use-agent-ui-store";
import { MENU_PARTS, useSettleThreads, type MenuKind } from "../thread-actions";
import { StatusGlyph } from "../thread-status";
import {
  THREAD_LINK,
  RowTime,
  RowTitle,
  titleWithDetail,
  rowBase,
  rowActive,
  rowIdle,
} from "./primitives";
import { ThreadRowFrame } from "./thread-row-frame";
import { useRowFill } from "./thread-selection";

const THREADS_PER_PROJECT = 6;

export const ProjectThreadRow = memo(function ProjectThreadRow({
  thread,
  detail,
  boardThread,
  active,
  activeThreadId,
  now,
  showProject,
  author,
  canManage,
  indent = true,
  onNavigate,
}: {
  thread: ThreadSummary;
  /** What tells it from another thread with its title (see `useThreadDetails`). */
  detail?: string;
  boardThread: BoardThread | undefined;
  active: boolean;
  activeThreadId: Id<"conversations"> | null;
  now: number;
  showProject?: string;
  /** Who started it, when that is someone else. */
  author?: string | null;
  canManage?: boolean;
  /** Rows under a project heading line up with its name. */
  indent?: boolean;
  onNavigate: () => void;
}) {
  const state = boardThread?.state ?? fallbackThreadState(thread.status);
  const unread = useIsUnread(
    { _id: thread._id, updatedAt: thread.updatedAt, state },
    activeThreadId,
  );
  const archived = thread.archivedAt !== null;
  const { isMarked, isFilled } = useRowFill(thread._id, active);
  const live = useLiveThread(thread._id, state);
  const name = titleWithDetail(thread.title, detail);
  return (
    <ThreadRowFrame
      thread={{
        ...thread,
        pinned: thread.pinnedAt !== null,
        archived,
        settle: settleOption(boardThread),
        read: showsUnread(state) ? { unread, at: thread.updatedAt } : undefined,
      }}
      activeThreadId={activeThreadId}
      height="h-8 pointer-coarse:h-10"
      canManage={canManage}
    >
      <Link
        href={agentHref(thread.projectId, { thread: thread._id })}
        aria-current={active ? "page" : undefined}
        onClick={onNavigate}
        title={live ? `${name} · ${live.activity}` : name}
        {...{ [THREAD_LINK]: "" }}
        className={cn(
          rowBase,
          "h-8 gap-2 pr-2 text-[13px] pointer-coarse:h-10",
          indent ? "pl-6" : "pl-2",
          isFilled ? rowActive : rowIdle,
          unread && !isFilled && "text-foreground",
          archived && "text-faint-foreground",
        )}
      >
        <StatusGlyph state={state} unread={unread} />
        <RowTitle detail={detail} className="flex-1">
          {thread.title}
          {showProject && (
            <span className="text-faint-foreground"> · {showProject}</span>
          )}
          {author && <span className="text-faint-foreground"> · {author}</span>}
        </RowTitle>
        {isMarked && <span className="sr-only">Selected</span>}
        {!active && <DraftMark threadId={thread._id} />}
        <RowTime at={thread.updatedAt} now={now} />
      </Link>
    </ThreadRowFrame>
  );
});

export const ProjectThreads = ({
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
  const { people, authorOf } = usePeople(projectId);
  const visible = useMemo(
    () => results.filter((thread) => thread.archivedAt === null),
    [results],
  );
  // Pinned ones count too: they are on screen, in the list above.
  const details = useThreadDetails(visible, boardById);

  if (status === "LoadingFirstPage") {
    return (
      <div className="flex flex-col gap-2 py-2 pr-2 pl-8" aria-hidden>
        <Skeleton className="h-3 w-4/5" />
        <Skeleton className="h-3 w-3/5" />
      </div>
    );
  }

  const listed = visible.filter((thread) => thread.pinnedAt === null);

  return (
    <ul className="flex flex-col gap-px">
      {listed.length === 0 &&
        (status === "Exhausted" || results.length > 0) && (
          <li className="text-faint-foreground flex h-8 items-center pl-8 text-xs">
            {results.length === 0 ? "No threads yet" : "No other threads"}
          </li>
        )}
      {listed.map((thread) => (
        <ProjectThreadRow
          key={thread._id}
          thread={thread}
          detail={details.get(thread._id)}
          boardThread={boardById.get(thread._id)}
          active={thread._id === activeThreadId}
          activeThreadId={activeThreadId}
          now={now}
          author={authorOf({ userId: thread.startedBy ?? undefined })}
          canManage={
            people?.role === "owner" ||
            (people?.role === "editor" && thread.startedBy === people.userId)
          }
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
  role,
  settleCount,
  onNewThread,
  onOpenEditor,
  onRename,
  onSettleAll,
  onDownload,
  onDelete,
}: {
  kind: MenuKind;
  role: ProjectView["role"];
  settleCount: number;
  onNewThread: () => void;
  onOpenEditor: () => void;
  onRename: () => void;
  onSettleAll: () => void;
  onDownload: () => void;
  onDelete: () => void;
}) => {
  const { Item, Separator } = MENU_PARTS[kind];
  return (
    <>
      {role !== "viewer" && (
        <Item onSelect={onNewThread}>
          <SquarePenIcon />
          New thread
        </Item>
      )}
      <Item onSelect={onOpenEditor}>
        <CodeXmlIcon />
        Open in Editor
      </Item>
      {role === "owner" && (
        <Item onSelect={onRename}>
          <PencilIcon />
          Rename…
        </Item>
      )}
      <Item onSelect={onDownload}>
        <DownloadIcon />
        Download as zip
      </Item>
      {settleCount > 0 && (
        <Item onSelect={onSettleAll}>
          <CircleCheckIcon />
          Settle {settleCount} thread{settleCount === 1 ? "" : "s"}
        </Item>
      )}
      {role === "owner" && (
        <>
          <Separator />
          <Item variant="destructive" onSelect={onDelete}>
            <Trash2Icon />
            Delete project…
          </Item>
        </>
      )}
    </>
  );
};

export const ProjectGroup = ({
  project,
  expanded,
  active,
  boardById,
  activeThreadId,
  now,
  onNavigate,
}: {
  project: ProjectView;
  expanded: boolean;
  active: boolean;
  boardById: Map<Id<"conversations">, BoardThread>;
  activeThreadId: Id<"conversations"> | null;
  now: number;
  onNavigate: () => void;
}) => {
  const router = useRouter();
  const convex = useConvex();
  const setProjectExpanded = useAgentUiStore((s) => s.setProjectExpanded);
  const settleThreads = useSettleThreads();
  const [menuOpen, setMenuOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const Folder = expanded ? FolderOpenIcon : FolderIcon;

  const settleable = useMemo(
    () =>
      [...boardById.values()].filter(
        (thread) => thread.projectId === project._id && thread.settleable,
      ),
    [boardById, project._id],
  );
  const settleAll = () => settleThreads(settleable.map((thread) => thread._id));

  const newThreadHref = agentHref(project._id);
  const items = (kind: MenuKind) => (
    <ProjectMenuItems
      kind={kind}
      role={project.role}
      settleCount={settleable.length}
      onNewThread={() => {
        router.push(newThreadHref);
        onNavigate();
        focusNewThread(newThreadHref);
      }}
      onOpenEditor={() => router.push(editorHref(project._id))}
      onRename={() => setRenaming(true)}
      onSettleAll={settleAll}
      onDownload={() =>
        void downloadZipWithToast(convex, project._id, project.name)
      }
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
          <ContextMenuContent
            className="w-52"
            onCloseAutoFocus={keepMovedFocus}
          >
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
                title="More actions"
                aria-label={`Options for ${project.name}`}
                className="text-muted-foreground hover:text-foreground data-[state=open]:bg-muted data-[state=open]:text-foreground [&_svg]:size-3.5"
              >
                <EllipsisIcon />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              side="right"
              className="w-52"
              onCloseAutoFocus={keepMovedFocus}
            >
              {items("dropdown")}
            </DropdownMenuContent>
          </DropdownMenu>
          {project.role !== "viewer" && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  asChild
                  variant="ghost"
                  size="icon-xs"
                  className="text-muted-foreground hover:text-foreground"
                >
                  <Link
                    href={newThreadHref}
                    aria-label={`New thread in ${project.name}`}
                    onClick={() => {
                      onNavigate();
                      focusNewThread(newThreadHref);
                    }}
                  >
                    <PlusIcon />
                  </Link>
                </Button>
              </TooltipTrigger>
              <TooltipContent>New thread</TooltipContent>
            </Tooltip>
          )}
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
