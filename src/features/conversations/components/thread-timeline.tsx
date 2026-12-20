"use client";

import type { ReactNode } from "react";

import {
  Conversation,
  ConversationContent,
  ConversationScrollButton,
} from "@/components/ai-elements/conversation";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

import type { Id } from "../../../../convex/_generated/dataModel";
import type { ThreadMessages } from "../hooks/use-conversations";
import type { Message } from "../types";
import { AssistantMessage, UserMessage } from "./message-item";

export type TimelineDensity = "compact" | "roomy";

/** Screen-reader announcement for the newest reply's state. */
const describeLatestReply = (message: Message | undefined) => {
  switch (message?.status) {
    case "processing":
      return "Flint is working on a reply.";
    case "completed":
      return "Flint replied.";
    case "failed":
      return `Reply failed: ${message.error ?? "unknown error"}`;
    case "cancelled":
      return "Reply stopped.";
    default:
      return "";
  }
};

const TimelineSkeleton = ({ density }: { density: TimelineDensity }) => (
  <div
    className={cn(
      "flex flex-col gap-6 py-4",
      density === "roomy" ? "mx-auto w-full max-w-3xl px-6" : "px-3",
    )}
    aria-hidden
  >
    <Skeleton className="h-10 w-full" />
    <div className="flex flex-col gap-2">
      <Skeleton className="h-3 w-20" />
      <Skeleton className="h-3 w-full" />
      <Skeleton className="h-3 w-4/5" />
    </div>
  </div>
);

interface ThreadTimelineProps {
  thread: ThreadMessages;
  density: TimelineDensity;
  /** Shown when the thread has no messages yet. */
  emptyState: ReactNode;
  retryingId: Id<"messages"> | null;
  onRetry: (messageId: Id<"messages">) => void;
  onReview?: (messageId: Id<"messages">) => void;
  reviewingId?: Id<"messages"> | null;
}

/**
 * A thread's messages: user turns, agent replies with their plan and work
 * log, streaming state and retry. Used compact in the editor's side panel and
 * roomy in the Agent layout.
 */
export const ThreadTimeline = ({
  thread,
  density,
  emptyState,
  retryingId,
  onRetry,
  onReview,
  reviewingId,
}: ThreadTimelineProps) => {
  const { messages, isLoading, canLoadEarlier, loadingEarlier, loadEarlier } =
    thread;
  const latestReply = messages.findLast((m) => m.role === "assistant");

  if (isLoading) {
    return (
      <div className="min-h-0 flex-1">
        <TimelineSkeleton density={density} />
      </div>
    );
  }

  if (messages.length === 0) {
    return <div className="min-h-0 flex-1 overflow-y-auto">{emptyState}</div>;
  }

  return (
    <>
      <Conversation>
        <ConversationContent
          className={cn(
            density === "roomy" &&
              "mx-auto w-full max-w-3xl gap-8 px-4 py-6 sm:px-6",
          )}
        >
          {canLoadEarlier && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className="self-center"
              disabled={loadingEarlier}
              onClick={loadEarlier}
            >
              {loadingEarlier ? "Loading…" : "Load earlier messages"}
            </Button>
          )}
          {messages.map((message) =>
            message.role === "user" ? (
              <UserMessage key={message._id} message={message} />
            ) : (
              <AssistantMessage
                key={message._id}
                message={message}
                retrying={retryingId === message._id}
                onRetry={
                  message._id === latestReply?._id
                    ? () => onRetry(message._id)
                    : undefined
                }
                onReview={onReview ? () => onReview(message._id) : undefined}
                reviewing={reviewingId === message._id}
              />
            ),
          )}
        </ConversationContent>
        <ConversationScrollButton />
      </Conversation>
      <p aria-live="polite" className="sr-only">
        {describeLatestReply(latestReply)}
      </p>
    </>
  );
};
