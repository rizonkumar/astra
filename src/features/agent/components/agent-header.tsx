"use client";

import { useConvex, useQuery } from "convex/react";
import {
  CalendarClockIcon,
  DownloadIcon,
  EllipsisIcon,
  DatabaseIcon,
  KeyRoundIcon,
  PanelLeftOpenIcon,
  PanelRightIcon,
  RocketIcon,
  UsersIcon,
} from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { CommandKbd } from "@/features/workbench/components/keybinding-kbd";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { DeployDialog } from "@/features/deploy/components/deploy-dialog";
import { openDeployDialog } from "@/features/deploy/store/use-deploy-dialog";
import { DatabaseDialog } from "@/features/database/components/database-dialog";
import { EnvDialog } from "@/features/env/components/env-dialog";
import { useThreadToolItems } from "@/features/conversations/components/thread-tool-items";
import { THREAD_MENU } from "@/features/conversations/lib/thread-tools";
import { SchedulesDialog } from "@/features/schedules/components/schedules-dialog";
import { downloadZipWithToast } from "@/features/folder-sync/lib/download-zip";
import { ProjectMenu } from "@/features/projects/components/project-menu";
import { openDatabaseDialog } from "@/features/database/store/use-database-dialog";
import { openEnvDialog } from "@/features/env/store/use-env-dialog";
import { openSchedulesDialog } from "@/features/schedules/store/use-schedules-dialog";
import { cn } from "@/lib/utils";
import { openPeopleDialog } from "@/features/members/store/use-people-dialog";
import { PresentPeople } from "@/features/members/components/present-people";
import { useCanManageThread } from "@/features/members/hooks/use-people";
import { useProjectAccess } from "@/features/members/hooks/use-project-access";

import { api } from "../../../../convex/_generated/api";
import type { Doc, Id } from "../../../../convex/_generated/dataModel";
import { useIsDesktop } from "../hooks/use-media-query";
import { agentHref } from "../lib/routes";
import { useAgentUiStore } from "../store/use-agent-ui-store";
import { LayoutSwitch } from "./layout-switch";
import {
  DeleteThreadDialog,
  InlineTitleInput,
  ThreadMenuItems,
  useThreadMenuActions,
} from "./thread-actions";

/** ⋯ menu for the open thread: find, jump to a prompt, rename, pin, copy link, deploy, archive, delete. */
const ThreadMenu = ({
  projectId,
  projectName,
  threadId,
  title,
  tools,
  onRename,
}: {
  projectId: Id<"projects">;
  projectName: string;
  threadId: Id<"conversations">;
  title: string;
  tools: { find: boolean; prompts: boolean };
  onRename: () => void;
}) => {
  const threadTools = useThreadToolItems(tools);
  const convex = useConvex();
  const thread = useQuery(api.conversations.getById, { id: threadId });
  const { isOwner } = useProjectAccess(projectId);
  const canManage = useCanManageThread(projectId, threadId);
  const actions = useThreadMenuActions();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const ref = {
    _id: threadId,
    projectId,
    title,
    pinned: thread?.pinnedAt !== undefined && thread?.pinnedAt !== null,
    archived: thread?.archivedAt !== undefined && thread?.archivedAt !== null,
  };

  return (
    <>
      <DropdownMenu>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Thread options"
                {...{ [THREAD_MENU]: "" }}
                className="text-muted-foreground data-[state=open]:bg-muted data-[state=open]:text-foreground pointer-coarse:size-10"
              >
                <EllipsisIcon />
              </Button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent>Thread options</TooltipContent>
        </Tooltip>
        <DropdownMenuContent
          align="end"
          className="w-52"
          onCloseAutoFocus={threadTools.onCloseAutoFocus}
        >
          {threadTools.items}
          {tools.find && <DropdownMenuSeparator />}
          <ThreadMenuItems
            kind="dropdown"
            thread={ref}
            canManage={canManage}
            onRename={onRename}
            onTogglePin={() => void actions.togglePin(ref)}
            onCopyLink={() => void actions.copyLink(ref)}
            onToggleArchive={() => actions.toggleArchive(ref, threadId)}
            onDelete={() => setConfirmDelete(true)}
          />
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => openPeopleDialog(projectId)}>
            <UsersIcon />
            People…
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() =>
              void downloadZipWithToast(convex, projectId, projectName)
            }
          >
            <DownloadIcon />
            Download as zip
          </DropdownMenuItem>
          {isOwner && (
            <>
              <DropdownMenuItem onSelect={() => openDeployDialog(projectId)}>
                <RocketIcon />
                Deploy project…
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => openEnvDialog(projectId)}>
                <KeyRoundIcon />
                Environment variables…
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => openDatabaseDialog(projectId)}>
                <DatabaseIcon />
                Database…
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => openSchedulesDialog(projectId)}>
                <CalendarClockIcon />
                Scheduled tasks…
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <DeleteThreadDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        onConfirm={() => actions.remove(ref, threadId)}
      />
    </>
  );
};

/** The thread's title in the breadcrumb; double-click (or Rename) edits it in place. */
const ThreadTitle = ({
  projectId,
  threadId,
  title,
  editing,
  onEditingChange,
}: {
  projectId: Id<"projects">;
  threadId: Id<"conversations">;
  title: string;
  editing: boolean;
  onEditingChange: (editing: boolean) => void;
}) => {
  const actions = useThreadMenuActions();
  const canManage = useCanManageThread(projectId, threadId);
  if (editing) {
    return (
      <InlineTitleInput
        title={title}
        onSave={(next) => actions.rename(threadId, next)}
        onDone={() => onEditingChange(false)}
        className="h-7 max-w-md px-1.5 text-[13px] font-medium"
      />
    );
  }
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <h1
          className="hover:bg-muted/70 cursor-text truncate rounded-md px-1.5 py-1 font-medium transition-colors duration-(--duration-fast)"
          aria-current="page"
          onDoubleClick={() => canManage && onEditingChange(true)}
        >
          {title}
        </h1>
      </TooltipTrigger>
      <TooltipContent>
        {title}
        {canManage && " · double-click to rename"}
      </TooltipContent>
    </Tooltip>
  );
};

const NO_TOOLS = { find: false, prompts: false };

interface AgentHeaderProps {
  /** undefined while loading; null on the all-threads page. */
  project?: Doc<"projects"> | null;
  threadId?: Id<"conversations"> | null;
  threadTitle?: string;
  /** What the open thread's timeline offers. */
  threadTools?: { find: boolean; prompts: boolean };
  /** Title shown when there is no project (e.g. "All threads"). */
  title?: string;
  /** Shows the Overview panel toggle. */
  overview?: { open: boolean; onToggle: () => void };
  /** Extra controls before the right-hand actions (e.g. Board | List). */
  children?: ReactNode;
}

/**
 * Agent layout top bar: "project / thread" breadcrumb, then the Editor |
 * Agent switch, the Overview toggle and the thread's ⋯ menu.
 */
export const AgentHeader = ({
  project,
  threadId,
  threadTitle,
  threadTools = NO_TOOLS,
  title = "All threads",
  overview,
  children,
}: AgentHeaderProps) => {
  const isDesktop = useIsDesktop();
  const setMobileSidebarOpen = useAgentUiStore((s) => s.setMobileSidebarOpen);
  // On desktop the collapsed rail carries its own Show sidebar button.
  const showSidebarButton = !isDesktop;
  const [editingTitle, setEditingTitle] = useState(false);

  return (
    <header className="flex h-11 shrink-0 items-center gap-1 px-2 sm:px-3">
      {showSidebarButton && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Show sidebar"
              className="text-muted-foreground pointer-coarse:size-10"
              onClick={() => setMobileSidebarOpen(true)}
            >
              <PanelLeftOpenIcon />
            </Button>
          </TooltipTrigger>
          <TooltipContent>
            Show sidebar <CommandKbd id="agentLayout.toggleSidebar" />
          </TooltipContent>
        </Tooltip>
      )}

      <nav
        aria-label="Breadcrumb"
        className="flex min-w-0 flex-1 items-center gap-0.5 text-[13px]"
      >
        {project === undefined ? (
          <Skeleton className="ml-1.5 h-3.5 w-40" />
        ) : project === null ? (
          <h1 className="truncate px-1.5 font-medium">{title}</h1>
        ) : (
          <>
            <Link
              href={agentHref(project._id)}
              className={cn(
                "hover:bg-muted/70 focus-visible:outline-ring truncate rounded-md px-1.5 py-1 transition-colors duration-(--duration-fast) focus-visible:outline-2",
                threadTitle
                  ? "text-muted-foreground max-w-[38%] shrink-0 max-sm:hidden"
                  : "min-w-0 font-medium",
              )}
            >
              {project.name}
            </Link>
            {threadTitle && (
              <>
                <span
                  aria-hidden
                  className="text-faint-foreground/70 max-sm:hidden"
                >
                  /
                </span>
                {threadId ? (
                  <ThreadTitle
                    projectId={project._id}
                    threadId={threadId}
                    title={threadTitle}
                    editing={editingTitle}
                    onEditingChange={setEditingTitle}
                  />
                ) : (
                  <span
                    className="truncate px-1.5 font-medium"
                    aria-current="page"
                  >
                    {threadTitle}
                  </span>
                )}
              </>
            )}
          </>
        )}
      </nav>

      <div className="flex shrink-0 items-center gap-1">
        {project && <PresentPeople projectId={project._id} />}
        {children}
        {project && (
          <LayoutSwitch
            projectId={project._id}
            current="agent"
            thread={threadId}
          />
        )}
        {overview && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Toggle overview panel"
                data-overview-toggle
                aria-pressed={overview.open}
                onClick={overview.onToggle}
                className={cn(
                  "text-muted-foreground pointer-coarse:size-10",
                  overview.open && "bg-muted text-foreground",
                )}
              >
                <PanelRightIcon />
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              Overview <CommandKbd id="agentLayout.toggleOverview" />
            </TooltipContent>
          </Tooltip>
        )}
        {project && !threadId && <ProjectMenu projectId={project._id} header />}
        {project && threadId && threadTitle && (
          <ThreadMenu
            projectId={project._id}
            projectName={project.name}
            threadId={threadId}
            title={threadTitle}
            tools={threadTools}
            onRename={() => setEditingTitle(true)}
          />
        )}
      </div>
      {project && (
        <>
          <DeployDialog />
          <EnvDialog />
          <DatabaseDialog />
          <SchedulesDialog />
        </>
      )}
    </header>
  );
};
