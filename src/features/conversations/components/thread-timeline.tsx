"use client";

import { useAction, useMutation, useQuery } from "convex/react";
import { ArrowDownIcon } from "lucide-react";
import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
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
import { REDUCED_MOTION, useMediaQuery } from "@/hooks/use-media-query";
import { useStableCallback } from "@/hooks/use-stable-callback";
import { cn } from "@/lib/utils";
import { usePeople } from "@/features/members/hooks/use-people";
import { getMutationErrorMessage } from "@/features/projects/components/file-explorer/errors";
import { useProjectAccess } from "@/features/members/hooks/use-project-access";
import { errorText } from "@/lib/error-text";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  useConversation,
  type ThreadMessages,
} from "../hooks/use-conversations";
import { useOpenThread } from "../hooks/use-open-thread";
import { useTimelinePaths } from "../hooks/use-timeline-paths";
import { describeLatestReply } from "../lib/describe-reply";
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

/** Reads the newest reply's state out as it changes. */
const ReplyAnnouncer = ({ reply }: { reply: Message | undefined }) => (
  <p aria-live="polite" className="sr-only">
    {describeLatestReply(reply)}
  </p>
);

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
  const reducedMotion = useMediaQuery(REDUCED_MOTION);
  if (isAtBottom) return null;
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      onClick={() => void scrollToBottom(reducedMotion ? "instant" : undefined)}
      className="bg-popover text-foreground hover:bg-muted shadow-overlay edge-paper animate-in fade-in-0 absolute bottom-3 left-1/2 h-7 -translate-x-1/2 gap-1.5 rounded-full px-3 text-xs motion-reduce:animate-none pointer-coarse:h-10"
    >
      <ArrowDownIcon className="size-3.5" />
      Jump to latest
    </Button>
  );
};

/** How long a message that was jumped to stays marked. */
const FOCUS_MS = 2_500;

/**
 * Scrolls to a message asked for by a link (a search result), loading earlier
 * pages until it is there, and marks it for a moment.
 */
const FocusMessage = ({
  messageId,
  thread,
  onFocused,
}: {
  messageId: Id<"messages">;
  thread: ThreadMessages;
  onFocused: () => void;
}) => {
  const { scrollRef, stopScroll } = useStickToBottomContext();
  const { messages, canLoadEarlier, loadingEarlier, loadEarlier } = thread;
  const done = useRef<Id<"messages"> | null>(null);

  useEffect(() => {
    if (done.current === messageId || messages.length === 0) return;
    if (!messages.some((message) => message._id === messageId)) {
      if (loadingEarlier) return;
      if (canLoadEarlier) return loadEarlier();
      done.current = messageId;
      toast.info("That message is no longer in this thread.");
      onFocused();
      return;
    }
    // After the list has stuck to the bottom for the first time.
    const timer = window.setTimeout(() => {
      const node = scrollRef.current?.querySelector<HTMLElement>(
        `[data-message="${messageId}"]`,
      );
      if (!node) return;
      done.current = messageId;
      stopScroll();
      node.scrollIntoView({ block: "center" });
      node.dataset.focused = "";
      window.setTimeout(() => delete node.dataset.focused, FOCUS_MS);
      onFocused();
    }, 100);
    return () => window.clearTimeout(timer);
  });

  return null;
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
  /** A message to scroll to, and what to do once it has been. */
  focusMessageId?: Id<"messages"> | null;
  onFocused?: () => void;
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
  focusMessageId,
  onFocused,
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
      setDraft({
        text: restored.content,
        mode: restored.mode,
        threadId: message.conversationId,
      });
    } catch (error) {
      toast.error(errorText(error));
    }
  };

  const forkFrom = async (message: Message) => {
    setForkingId(message._id);
    try {
      const { thread: forked, draft } = await fork({ messageId: message._id });
      openThread(forked);
      if (draft) {
        setDraft({
          text: draft.text,
          mode: draft.mode ?? "agent",
          add: true,
          threadId: forked._id,
        });
      }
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

  // Turns are memoized: with stable handlers and a stable context value, a
  // streaming reply renders its own turn and leaves the others alone.
  const retry = useStableCallback(onRetry);
  const review = useStableCallback(
    (...args: Parameters<NonNullable<typeof onReview>>) => onReview?.(...args),
  );
  const canReview = onReview !== undefined;
  const forkMessage = useStableCallback(
    (message: Message) => void forkFrom(message),
  );
  const latestReplyId = latestReply?._id ?? null;
  const timeline = useMemo(
    () => ({
      density,
      projectFiles,
      filesByMessage,
      branchRuns,
      pullReview,
      latestReplyId,
      running,
      retryingId,
      onRetry: retry,
      onReview: canReview ? review : undefined,
      reviewingId,
      canEdit,
      authorOf,
      onEditFrom: canEdit ? setEditing : undefined,
      onFork: canEdit ? forkMessage : undefined,
      forkingId,
    }),
    [
      density,
      projectFiles,
      filesByMessage,
      branchRuns,
      pullReview,
      latestReplyId,
      running,
      retryingId,
      retry,
      canReview,
      review,
      reviewingId,
      canEdit,
      authorOf,
      forkMessage,
      forkingId,
    ],
  );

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
    <TimelineProvider value={timeline}>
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
              <div
                data-message={message._id}
                className="data-focused:bg-muted/70 data-focused:ring-muted/70 flex min-w-0 flex-col rounded-md transition-colors duration-(--duration-normal) data-focused:ring-4"
              >
                {message.role === "user" ? (
                  <UserMessage message={message} />
                ) : (
                  <AssistantMessage message={message} />
                )}
              </div>
              {memory?.throughMessageId === message._id && (
                <MemoryDivider summary={memory.summary} />
              )}
            </Fragment>
          ))}
        </ConversationContent>
        <ScrollOverlays />
        {focusMessageId && (
          <FocusMessage
            messageId={focusMessageId}
            thread={thread}
            onFocused={() => onFocused?.()}
          />
        )}
      </Conversation>
      <ReplyAnnouncer reply={latestReply} />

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
