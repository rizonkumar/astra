"use client";

import { formatDistanceToNowStrict } from "date-fns";
import { CheckIcon } from "lucide-react";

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
}: PastConversationsDialogProps) => (
  <CommandDialog
    open={open}
    onOpenChange={onOpenChange}
    title="Past conversations"
    description="Search and open a previous conversation"
  >
    <CommandInput placeholder="Search conversations…" />
    <CommandList>
      <CommandEmpty>No conversations found.</CommandEmpty>
      <CommandGroup heading="Conversations">
        {threads.map((thread) => (
          <CommandItem
            key={thread._id}
            value={`${thread.title} ${thread._id}`}
            onSelect={() => {
              onSelect(thread._id);
              onOpenChange(false);
            }}
          >
            <span className="min-w-0 flex-1 truncate">{thread.title}</span>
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
    </CommandList>
  </CommandDialog>
);
