"use client";

import {
  EllipsisIcon,
  GlobeIcon,
  HistoryIcon,
  PlusIcon,
  Trash2Icon,
} from "lucide-react";
import { useState, type ReactNode } from "react";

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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { ActivityButton } from "@/features/activity/components/activity-button";
import { ThreadMarkdownItems } from "@/features/sharing/components/thread-markdown-items";

import type { Id } from "../../../../convex/_generated/dataModel";
import { TRASH_DAYS } from "../../../../convex/lib/trashLimits";
import { THREAD_MENU } from "../lib/thread-tools";
import { useThreadToolItems } from "./thread-tool-items";

const IconAction = ({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) => (
  <Tooltip>
    <TooltipTrigger asChild>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={label}
        onClick={onClick}
      >
        {children}
      </Button>
    </TooltipTrigger>
    <TooltipContent>{label}</TooltipContent>
  </Tooltip>
);

interface ConversationHeaderProps {
  title: string;
  canDelete: boolean;
  /** Omitted for people who only view the project. */
  onNew?: () => void;
  onShowHistory: () => void;
  onDelete: () => void;
  /** Opens the public link; omitted for everyone but the project's owner. */
  onShare?: () => void;
  /** The open thread, once it has messages to copy. */
  threadId: Id<"conversations"> | null;
  /** What the open thread's timeline offers. */
  tools: { find: boolean; prompts: boolean };
}

export const ConversationHeader = ({
  title,
  canDelete,
  onNew,
  onShowHistory,
  onDelete,
  onShare,
  threadId,
  tools,
}: ConversationHeaderProps) => {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const threadTools = useThreadToolItems(tools);

  return (
    <header className="border-border flex h-9 shrink-0 items-center gap-1 border-b pr-1 pl-3 pointer-coarse:h-11">
      <h2
        className="min-w-0 flex-1 truncate text-[13px] font-medium"
        title={title}
      >
        {title}
      </h2>
      {/* On a phone the bar at the top has no room for it. */}
      <ActivityButton className="text-foreground sm:hidden" />
      <IconAction label="Past conversations" onClick={onShowHistory}>
        <HistoryIcon />
      </IconAction>
      {onNew && (
        <IconAction label="New conversation" onClick={onNew}>
          <PlusIcon />
        </IconAction>
      )}
      {(canDelete || onShare || tools.find) && (
        <DropdownMenu>
          <Tooltip>
            <TooltipTrigger asChild>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Conversation options"
                  {...{ [THREAD_MENU]: "" }}
                >
                  <EllipsisIcon />
                </Button>
              </DropdownMenuTrigger>
            </TooltipTrigger>
            <TooltipContent>More actions</TooltipContent>
          </Tooltip>
          <DropdownMenuContent
            align="end"
            onCloseAutoFocus={threadTools.onCloseAutoFocus}
          >
            {threadTools.items}
            {tools.find && (canDelete || onShare || threadId) && (
              <DropdownMenuSeparator />
            )}
            {threadId && (
              <ThreadMarkdownItems
                threadId={threadId}
                Item={DropdownMenuItem}
              />
            )}
            {onShare && (
              <DropdownMenuItem onSelect={onShare}>
                <GlobeIcon />
                Share publicly…
              </DropdownMenuItem>
            )}
            {(onShare || threadId) && canDelete && <DropdownMenuSeparator />}
            {canDelete && (
              <DropdownMenuItem
                variant="destructive"
                onSelect={() => setConfirmOpen(true)}
              >
                <Trash2Icon />
                Delete conversation
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this conversation?</AlertDialogTitle>
            <AlertDialogDescription>
              Files the agent changed stay as they are. You can restore it from
              Recently deleted for {TRASH_DAYS} days.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={onDelete}>
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </header>
  );
};
