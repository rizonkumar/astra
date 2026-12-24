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
import { useShared } from "@/hooks/use-shared";
import { useStableCallback } from "@/hooks/use-stable-callback";
import { cn } from "@/lib/utils";
import { matchesCommand } from "@/features/keybindings/use-shortcuts";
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
import { hasPromptList } from "../lib/thread-prompts";
import { inThread, onThreadTool, THREAD_MENU } from "../lib/thread-tools";
import { useComposerStore } from "../store/use-composer-store";
import { useFeedbackStore } from "../store/use-feedback-store";
import { usePromptEdit } from "../store/use-prompt-edit";
import type { AgentMode, Message } from "../types";
import { MemoryDivider } from "./memory-divider";
import { AssistantMessage, UserMessage } from "./message-item";
import { startPromptEdit } from "./prompt-editor";
import { PromptRail } from "./prompt-rail";
import { RunLine } from "./run-line";
import { ThreadFind } from "./thread-find";
import {
  TimelineFilesProvider,
  TimelineProvider,
  type TimelineDensity,
} from "./timeline-context";

export type { TimelineDensity } from "./timeline-context";

/**
 * One column for both layouts: the full panel in the editor's side chat,
 * about 760px in the Agent layout. Turns are 24px apart in both.
 */
const COLUMN = {
  compact: "gap-6 px-3 py-4",
  roomy: "mx-auto w-full max-w-3xl gap-6 px-4 py-6 sm:px-6",
} as const;

/**
 * Reads the newest reply's state out as it changes. A first message comes with
 * its thread, and what a live region starts with isn't read: a running reply
 * is therefore written a moment later.
 */
const ReplyAnnouncer = ({ reply }: { reply: Message | undefined }) => {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setReady(true), 500);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <p aria-live="polite" className="sr-only">
      {ready || reply?.status !== "processing"
        ? describeLatestReply(reply)
        : ""}
    </p>
  );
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
 * the last reply's buttons. During a run its line has the jump instead.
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
      // A long reply is read from its beginning.
      const tall = node.offsetHeight > (scrollRef.current?.clientHeight ?? 0);
      node.scrollIntoView({ block: tall ? "start" : "center" });
      node.dataset.focused = "";
      window.setTimeout(() => delete node.dataset.focused, FOCUS_MS);
      onFocused();
    }, 100);
    return () => window.clearTimeout(timer);
  });

  return null;
};

/**
 * The find bar and the list of prompts of the open thread: ⌘F while focus is
 * in the thread or its composer, and the thread's menu, open them.
 */
const useThreadTools = (threadId: Id<"conversations"> | null) => {
  /** The thread find is open in; another thread starts without it. */
  const [findIn, setFindIn] = useState<Id<"conversations"> | null>(null);
  const [asked, setAsked] = useState({ find: 0, prompts: 0 });
  const opener = useRef<HTMLElement | null>(null);

  const open = useStableCallback((tool: "find" | "prompts") => {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement && active.closest("[role=search]"))) {
      opener.current =
        active instanceof HTMLElement && active !== document.body
          ? active
          : null;
    }
    if (tool === "find") setFindIn(threadId);
    setAsked((before) => ({ ...before, [tool]: before[tool] + 1 }));
  });
  /** Back to what had focus; the menu when it was opened from there. */
  const returnFocus = () => {
    const back = opener.current?.isConnected
      ? opener.current
      : document.querySelector<HTMLElement>(`[${THREAD_MENU}]`);
    back?.focus({ preventScroll: true });
  };

  useEffect(() => {
    if (!threadId) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !inThread(event.target)) return;
      if (!matchesCommand(event, "thread.find")) return;
      event.preventDefault();
      open("find");
    };
    window.addEventListener("keydown", onKeyDown);
    const stopTools = onThreadTool(open);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      stopTools();
    };
  }, [threadId, open]);

  return {
    finding: threadId !== null && findIn === threadId,
    asked,
    closeFind: () => {
      setFindIn(null);
      returnFocus();
    },
    returnFocus,
  };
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
  const tools = useThreadTools(isLoading ? null : conversationId);
  const runningReply = messages.findLast((m) => m.status === "processing");
  const running = runningReply !== undefined;
  const conversation = useConversation(conversationId);
  const memory = conversation?.memory;
  const onBranch = conversation?.onBranch === true;
  const [goingBack, setGoingBack] = useState<Message | null>(null);
  const editingId = usePromptEdit((store) =>
    conversationId ? (store.edits[conversationId]?.messageId ?? null) : null,
  );
  const [forkingId, setForkingId] = useState<Id<"messages"> | null>(null);

  const filesByMessage = useShared(
    useQuery(
      api.checkpoints.filesByConversation,
      conversationId ? { conversationId } : "skip",
    ),
  );
  const branchRuns = useShared(
    useQuery(
      api.branches.runChanges,
      conversationId ? { conversationId } : "skip",
    ),
  );
  const pullReview = useShared(
    useQuery(
      api.pullReviews.list,
      conversation?.review ? { conversationId: conversation._id } : "skip",
    ),
  );
  const rewindTo = useMutation(api.conversations.rewindTo);
  const fork = useAction(api.forks.fork);
  const openThread = useOpenThread();
  const setDraft = useComposerStore((store) => store.setDraft);

  useEffect(() => {
    void useFeedbackStore.persist.rehydrate();
  }, []);

  const goBackTo = async (message: Message) => {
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
      latestReplyId,
      running,
      retryingId,
      onRetry: retry,
      onReview: canReview ? review : undefined,
      reviewingId,
      canEdit,
      authorOf,
      onEdit: canEdit ? startPromptEdit : undefined,
      editingId: canEdit ? editingId : null,
      onBranch,
      onGoBackTo: canEdit ? setGoingBack : undefined,
      onFork: canEdit ? forkMessage : undefined,
      forkingId,
    }),
    [
      density,
      latestReplyId,
      running,
      retryingId,
      retry,
      canReview,
      review,
      reviewingId,
      canEdit,
      authorOf,
      editingId,
      onBranch,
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
      <Conversation className="@container/thread flex flex-col">
        <ConversationContent
          // A click on the text puts focus here, so the thread's keys work.
          tabIndex={-1}
          role="group"
          aria-label="Messages"
          className={cn("@container/timeline outline-none", COLUMN[density])}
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
          <TimelineFilesProvider value={projectFiles}>
            {messages.map((message) => (
              <Fragment key={message._id}>
                <div
                  data-message={message._id}
                  // Where focus lands after a jump to it.
                  tabIndex={message.role === "user" ? -1 : undefined}
                  className="focus-visible:outline-ring data-focused:bg-muted/70 data-focused:ring-muted/70 flex min-w-0 flex-col rounded-md transition-colors duration-(--duration-normal) focus-visible:outline-2 focus-visible:outline-offset-4 data-focused:ring-4"
                >
                  {message.role === "user" ? (
                    <UserMessage message={message} />
                  ) : (
                    <AssistantMessage
                      message={message}
                      files={filesByMessage?.[message._id]}
                      branchFiles={branchRuns?.byRun[message._id]}
                      branchName={branchRuns?.branch.name}
                      pullComments={pullReview?.byMessage[message._id]}
                      review={pullReview?.review}
                    />
                  )}
                </div>
                {memory?.throughMessageId === message._id && (
                  <MemoryDivider summary={memory.summary} />
                )}
              </Fragment>
            ))}
          </TimelineFilesProvider>
        </ConversationContent>
        {runningReply ? <RunLine message={runningReply} /> : <ScrollOverlays />}
        {hasPromptList(thread) && (
          <PromptRail
            key={conversationId}
            thread={thread}
            asked={tools.asked.prompts}
            authorOf={authorOf}
            returnFocus={tools.returnFocus}
          />
        )}
        {tools.finding && (
          <ThreadFind
            key={`find ${conversationId}`}
            thread={thread}
            asked={tools.asked.find}
            onClose={tools.closeFind}
          />
        )}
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
        open={goingBack !== null}
        onOpenChange={(open) => !open && setGoingBack(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Go back to this message?</AlertDialogTitle>
            <AlertDialogDescription>
              {goingBack && laterChanges(goingBack)
                ? "Files the agent changed from here on go back to how they were before this message, and the later messages are removed."
                : "This message and the ones after it are removed."}{" "}
              Its text goes back into the composer. To keep this thread as it
              is, use Edit or Fork instead: both go on in a new thread.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => goingBack && void goBackTo(goingBack)}
            >
              Go back
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </TimelineProvider>
  );
};
