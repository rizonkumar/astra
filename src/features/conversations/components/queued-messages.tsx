"use client";

import { ClockIcon, XIcon } from "lucide-react";

import { Button } from "@/components/ui/button";

import type { QueuedMessage } from "../hooks/use-message-queue";

/** Messages waiting for the running reply to finish, above the composer. */
export const QueuedMessages = ({
  queue,
  onRemove,
  onRetry,
}: {
  queue: QueuedMessage[];
  onRemove: (id: number) => void;
  onRetry: (id: number) => void;
}) => {
  if (queue.length === 0) return null;
  return (
    <ul aria-label="Queued messages" className="flex flex-col gap-1 px-1">
      {queue.map((item) => (
        <li
          key={item.id}
          className="bg-muted/50 flex h-8 min-w-0 items-center gap-2 rounded-lg pr-1 pl-2.5 text-[13px]"
        >
          <ClockIcon
            aria-hidden
            className="text-faint-foreground size-3.5 shrink-0 stroke-[1.5]"
          />
          <span className="text-muted-foreground min-w-0 flex-1 truncate">
            {item.submission.text || "Images"}
          </span>
          <span className="text-faint-foreground shrink-0 text-[11px] max-sm:hidden">
            {item.failed ? "Couldn't send" : "Sends when Flint finishes"}
          </span>
          {item.failed && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => onRetry(item.id)}
            >
              Retry
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="Remove queued message"
            onClick={() => onRemove(item.id)}
          >
            <XIcon />
          </Button>
        </li>
      ))}
    </ul>
  );
};
