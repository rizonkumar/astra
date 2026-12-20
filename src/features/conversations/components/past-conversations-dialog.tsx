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

import type { Doc, Id } from "../../../../convex/_generated/dataModel";

interface PastConversationsDialogProps {
  conversations: Doc<"conversations">[];
  activeId: Id<"conversations"> | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (conversationId: Id<"conversations">) => void;
}

export const PastConversationsDialog = ({
  conversations,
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
        {conversations.map((conversation) => (
          <CommandItem
            key={conversation._id}
            value={`${conversation.title} ${conversation._id}`}
            onSelect={() => {
              onSelect(conversation._id);
              onOpenChange(false);
            }}
          >
            <span className="min-w-0 flex-1 truncate">
              {conversation.title}
            </span>
            <span className="text-muted-foreground shrink-0 text-xs tabular-nums">
              {formatDistanceToNowStrict(conversation.updatedAt, {
                addSuffix: true,
              })}
            </span>
            {conversation._id === activeId && (
              <CheckIcon
                aria-label="Current"
                className="text-primary size-3.5"
              />
            )}
          </CommandItem>
        ))}
      </CommandGroup>
    </CommandList>
  </CommandDialog>
);
