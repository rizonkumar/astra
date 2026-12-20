"use client";

import { useMutation } from "convex/react";
import {
  EllipsisIcon,
  Link2Icon,
  PanelLeftOpenIcon,
  PanelRightIcon,
  PencilIcon,
  RocketIcon,
  Trash2Icon,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { DeployDialog } from "@/features/deploy/components/deploy-dialog";
import { openDeployDialog } from "@/features/deploy/store/use-deploy-dialog";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import type { Doc, Id } from "../../../../convex/_generated/dataModel";
import { useIsDesktop } from "../hooks/use-media-query";
import { agentHref } from "../lib/routes";
import { useAgentUiStore } from "../store/use-agent-ui-store";
import { LayoutSwitch } from "./layout-switch";

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong.";

/** ⋯ menu for the open thread: rename, copy its link, delete. */
const ThreadMenu = ({
  projectId,
  threadId,
  title,
}: {
  projectId: Id<"projects">;
  threadId: Id<"conversations">;
  title: string;
}) => {
  const router = useRouter();
  const rename = useMutation(api.conversations.rename);
  const remove = useMutation(api.conversations.remove);
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState(title);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(
        new URL(agentHref(projectId, { thread: threadId }), location.origin)
          .href,
      );
      toast.success("Link copied");
    } catch {
      toast.error("Couldn't copy the link.");
    }
  };

  const saveTitle = () => {
    const next = draft.trim();
    if (!next || next === title) return setRenaming(false);
    rename({ id: threadId, title: next })
      .then(() => setRenaming(false))
      .catch((error: unknown) => toast.error(errorText(error)));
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
                className="text-muted-foreground pointer-coarse:size-10"
              >
                <EllipsisIcon />
              </Button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent>Thread options</TooltipContent>
        </Tooltip>
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuItem
            onSelect={() => {
              setDraft(title);
              setRenaming(true);
            }}
          >
            <PencilIcon />
            Rename
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void copyLink()}>
            <Link2Icon />
            Copy link
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => openDeployDialog(projectId)}>
            <RocketIcon />
            Deploy project…
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            onSelect={() => setConfirmDelete(true)}
          >
            <Trash2Icon />
            Delete thread
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={renaming} onOpenChange={setRenaming}>
        <DialogContent className="sm:max-w-md">
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              saveTitle();
            }}
          >
            <DialogHeader>
              <DialogTitle>Rename thread</DialogTitle>
              <DialogDescription className="sr-only">
                Give this thread a new title
              </DialogDescription>
            </DialogHeader>
            <Input
              autoFocus
              aria-label="Thread title"
              value={draft}
              maxLength={80}
              onChange={(event) => setDraft(event.target.value)}
            />
            <DialogFooter>
              <Button
                type="button"
                variant="ghost"
                onClick={() => setRenaming(false)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={!draft.trim()}>
                Save
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this thread?</AlertDialogTitle>
            <AlertDialogDescription>
              Its messages are removed for good. Files the agent changed stay as
              they are.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                router.replace(agentHref(projectId));
                remove({ id: threadId }).catch((error: unknown) =>
                  toast.error(errorText(error)),
                );
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};

interface AgentHeaderProps {
  /** undefined while loading; null on the all-threads page. */
  project?: Doc<"projects"> | null;
  threadId?: Id<"conversations"> | null;
  threadTitle?: string;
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
  title = "All threads",
  overview,
  children,
}: AgentHeaderProps) => {
  const isDesktop = useIsDesktop();
  const sidebarOpen = useAgentUiStore((s) => s.sidebarOpen);
  const setSidebarOpen = useAgentUiStore((s) => s.setSidebarOpen);
  const setMobileSidebarOpen = useAgentUiStore((s) => s.setMobileSidebarOpen);
  const showSidebarButton = !isDesktop || !sidebarOpen;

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
              onClick={() =>
                isDesktop ? setSidebarOpen(true) : setMobileSidebarOpen(true)
              }
            >
              <PanelLeftOpenIcon />
            </Button>
          </TooltipTrigger>
          <TooltipContent>
            Show sidebar <Kbd>⌘B</Kbd>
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
          <span className="truncate px-1.5 font-medium">{title}</span>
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
                <span
                  className="truncate px-1.5 font-medium"
                  aria-current="page"
                  title={threadTitle}
                >
                  {threadTitle}
                </span>
              </>
            )}
          </>
        )}
      </nav>

      <div className="flex shrink-0 items-center gap-1">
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
              Overview <Kbd>⌘⌥B</Kbd>
            </TooltipContent>
          </Tooltip>
        )}
        {project && threadId && threadTitle && (
          <ThreadMenu
            projectId={project._id}
            threadId={threadId}
            title={threadTitle}
          />
        )}
      </div>
      {project && <DeployDialog />}
    </header>
  );
};
