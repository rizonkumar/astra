"use client";

import { useAction, useMutation, useQuery } from "convex/react";
import { ArrowDownIcon } from "lucide-react";
import { Fragment, useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { useStickToBottomContext } from "use-stick-to-bottom";

import {
  Conversation,
  ConversationContent,
} from "@/components/ai-elements/conversation";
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
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { usePeople } from "@/features/members/hooks/use-people";
import { getMutationErrorMessage } from "@/features/projects/components/file-explorer/errors";
import { useProjectAccess } from "@/features/members/hooks/use-project-access";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  useConversation,
  type ThreadMessages,
} from "../hooks/use-conversations";
import { useOpenThread } from "../hooks/use-open-thread";
import { useTimelinePaths } from "../hooks/use-timeline-paths";
import { useComposerStore } from "../store/use-composer-store";
import { useFeedbackStore } from "../store/use-feedback-store";
import type { AgentMode, Message } from "../types";
import { MemoryDivider } from "./memory-divider";
import { AssistantMessage, UserMessage } from "./message-item";
import { TimelineProvider, type TimelineDensity } from "./timeline-context";

export type { TimelineDensity } from "./timeline-context";

/**
 * One column for both layouts: the full panel in the editor's side chat,
 * about 760px in the Agent layout. Turns are 24px apart in both.
 */
const COLUMN = {
  compact: "gap-6 px-3 py-4",
  roomy: "mx-auto w-full max-w-3xl gap-6 px-4 py-6 sm:px-6",
} as const;

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong.";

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
  <div className={cn("flex flex-col", COLUMN[density])} aria-hidden>
    <Skeleton className="ml-auto h-9 w-2/3 rounded-2xl" />
    <div className="flex flex-col gap-2">
      <Skeleton className="h-3 w-20" />
      <Skeleton className="h-3 w-full" />
      <Skeleton className="h-3 w-4/5" />
    </div>
  </div>
);

/**
 * One overlay on the scroll area: a centred "Jump to latest" pill, only while
 * the user is scrolled up from the bottom. At the bottom nothing floats over
 * the last reply's buttons.
 */
const ScrollOverlays = () => {
  const { isAtBottom, scrollToBottom } = useStickToBottomContext();
  if (isAtBottom) return null;
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      onClick={() => void scrollToBottom()}
      className="bg-popover text-foreground hover:bg-muted shadow-overlay edge-paper animate-in fade-in-0 absolute bottom-3 left-1/2 h-7 -translate-x-1/2 gap-1.5 rounded-full px-3 text-xs motion-reduce:animate-none pointer-coarse:h-10"
    >
      <ArrowDownIcon className="size-3.5" />
      Jump to latest
    </Button>
  );
};

interface ThreadTimelineProps {
  thread: ThreadMessages;
  density: TimelineDensity;
  /** Shown when the thread has no messages yet. */
  emptyState: ReactNode;
  retryingId: Id<"messages"> | null;
  onRetry: (messageId: Id<"messages">, mode?: AgentMode) => void;
  /** Opens the review of a reply's changes, optionally on one file. */
  onReview?: (messageId: Id<"messages">, fileId?: Id<"checkpoints">) => void;
  reviewingId?: Id<"messages"> | null;
}

/**
 * A thread's turns: user bubbles and agent replies with their reasoning,
 * plan, work log, changed files and footer actions. Shared by the editor's
 * side chat (compact) and the Agent layout (roomy). Sticks to the bottom
 * while a reply streams and lets go when the user scrolls up.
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
  const conversationId = messages[0]?.conversationId ?? null;
  const running = messages.some((m) => m.status === "processing");
  const conversation = useConversation(conversationId);
  const memory = conversation?.memory;
  const onBranch = conversation?.onBranch === true;
  const [editing, setEditing] = useState<Message | null>(null);
  const [forkingId, setForkingId] = useState<Id<"messages"> | null>(null);

  const filesByMessage = useQuery(
    api.checkpoints.filesByConversation,
    conversationId ? { conversationId } : "skip",
  );
  const branchRuns = useQuery(
    api.branches.runChanges,
    conversationId ? { conversationId } : "skip",
  );
  const pullReview = useQuery(
    api.pullReviews.list,
    conversation?.review ? { conversationId: conversation._id } : "skip",
  );
  const rewindTo = useMutation(api.conversations.rewindTo);
  const fork = useAction(api.forks.fork);
  const openThread = useOpenThread();
  const setDraft = useComposerStore((store) => store.setDraft);

  useEffect(() => {
    void useFeedbackStore.persist.rehydrate();
  }, []);

  const editFrom = async (message: Message) => {
    try {
      let restored = await rewindTo({ messageId: message._id });
      // A long thread goes back a stretch at a time.
      while (!restored.done) {
        restored = await rewindTo({ messageId: message._id });
      }
      setDraft({ text: restored.content, mode: restored.mode });
    } catch (error) {
      toast.error(errorText(error));
    }
  };

  const forkFrom = async (message: Message) => {
    setForkingId(message._id);
    try {
      const { thread: forked, draft } = await fork({ messageId: message._id });
      openThread(forked);
      if (draft) setDraft({ text: draft.text, mode: draft.mode ?? "agent" });
      toast.success("Forked into a new thread", {
        description: onBranch
          ? "It has a branch of its own. This thread stays as it is."
          : "It works on the project's files as they are now.",
      });
    } catch (error) {
      toast.error(getMutationErrorMessage(error, "Couldn't fork the thread."));
    } finally {
      setForkingId(null);
    }
  };

  /** Turns from `message` on that changed files, for the confirmation. */
  const laterChanges = (message: Message) =>
    messages
      .filter((m) => m._creationTime >= message._creationTime)
      .some(
        (m) =>
          (filesByMessage?.[m._id] ?? []).some(
            (f) => f.status !== "reverted",
          ) || (branchRuns?.byRun[m._id]?.length ?? 0) > 0,
      );

  const projectFiles = useTimelinePaths(messages);
  const projectId = messages[0]?.projectId ?? null;
  const { canEdit } = useProjectAccess(projectId);
  const { authorOf } = usePeople(projectId);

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
    <TimelineProvider
      value={{
        density,
        projectFiles,
        filesByMessage,
        branchRuns,
        pullReview,
        latestReplyId: latestReply?._id ?? null,
        running,
        retryingId,
        onRetry,
        onReview,
        reviewingId,
        canEdit,
        authorOf,
        onEditFrom: canEdit ? setEditing : undefined,
        onFork: canEdit ? (message) => void forkFrom(message) : undefined,
        forkingId,
      }}
    >
      <Conversation>
        <ConversationContent
          className={cn("@container/timeline", COLUMN[density])}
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
          {messages.map((message) => (
            <Fragment key={message._id}>
              {message.role === "user" ? (
                <UserMessage message={message} />
              ) : (
                <AssistantMessage message={message} />
              )}
              {memory?.throughMessageId === message._id && (
                <MemoryDivider summary={memory.summary} />
              )}
            </Fragment>
          ))}
        </ConversationContent>
        <ScrollOverlays />
      </Conversation>
      <p aria-live="polite" className="sr-only">
        {describeLatestReply(latestReply)}
      </p>

      <AlertDialog
        open={editing !== null}
        onOpenChange={(open) => !open && setEditing(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Edit from this message?</AlertDialogTitle>
            <AlertDialogDescription>
              {editing && laterChanges(editing)
                ? "Files the agent changed from here on go back to how they were before this message, and the later messages are removed."
                : "This message and the ones after it are removed."}{" "}
              Its text goes back into the composer so you can change it.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => editing && void editFrom(editing)}
            >
              Restore and edit
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </TimelineProvider>
  );
};
