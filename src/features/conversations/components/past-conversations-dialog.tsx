"use client";

import { formatDistanceToNowStrict } from "date-fns";
import { ArchiveIcon, CheckIcon } from "lucide-react";
import { useState } from "react";

import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";

import type { Id } from "../../../../convex/_generated/dataModel";
import type { ThreadSummary } from "../types";

interface PastConversationsDialogProps {
  threads: ThreadSummary[];
  canLoadMore: boolean;
  onLoadMore: () => void;
  activeId: Id<"conversations"> | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (conversationId: Id<"conversations">) => void;
}

export const PastConversationsDialog = ({
  threads,
  canLoadMore,
  onLoadMore,
  activeId,
  open,
  onOpenChange,
  onSelect,
}: PastConversationsDialogProps) => {
  const [showArchived, setShowArchived] = useState(false);
  const archivedCount = threads.filter(
    (thread) => thread.archivedAt !== null,
  ).length;
  // Archived threads stay out of the list unless asked for (or open now).
  const listed = threads.filter(
    (thread) =>
      showArchived || thread.archivedAt === null || thread._id === activeId,
  );

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Past conversations"
      description="Search and open a previous conversation"
    >
      <CommandInput placeholder="Search conversations…" />
      <CommandList>
        <CommandEmpty>
          {listed.length === 0
            ? "No conversations yet. Start one from the composer."
            : "No conversations match."}
        </CommandEmpty>
        <CommandGroup heading="Conversations">
          {listed.map((thread) => (
            <CommandItem
              key={thread._id}
              value={`${thread.title} ${thread._id}`}
              onSelect={() => {
                onSelect(thread._id);
                onOpenChange(false);
              }}
            >
              <span className="min-w-0 flex-1 truncate">{thread.title}</span>
              {thread.archivedAt !== null && (
                <span className="text-faint-foreground shrink-0 text-xs">
                  Archived
                </span>
              )}
              <span className="text-muted-foreground shrink-0 text-xs tabular-nums">
                {formatDistanceToNowStrict(thread.updatedAt, {
                  addSuffix: true,
                })}
              </span>
              {thread._id === activeId && (
                <CheckIcon
                  aria-label="Current"
                  className="text-primary size-3.5"
                />
              )}
            </CommandItem>
          ))}
          {canLoadMore && (
            <CommandItem value="load-more-conversations" onSelect={onLoadMore}>
              <span className="text-muted-foreground">
                Load older conversations
              </span>
            </CommandItem>
          )}
        </CommandGroup>
        {archivedCount > 0 && (
          <CommandGroup>
            <CommandItem
              value="toggle-archived-conversations"
              onSelect={() => setShowArchived(!showArchived)}
            >
              <ArchiveIcon />
              <span className="text-muted-foreground">
                {showArchived
                  ? "Hide archived"
                  : `Show archived (${archivedCount})`}
              </span>
            </CommandItem>
          </CommandGroup>
        )}
      </CommandList>
    </CommandDialog>
  );
};
