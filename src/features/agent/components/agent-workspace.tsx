"use client";

import { useQuery } from "convex/react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
} from "@/components/ui/drawer";
import { ThreadBranchChip } from "@/features/branches/components/thread-branch-chip";
import { ComparisonBar } from "@/features/compare/components/comparison-bar";
import { Composer } from "@/features/conversations/components/composer";
import { ThreadTimeline } from "@/features/conversations/components/thread-timeline";
import {
  useConversation,
  useThreadMessages,
} from "@/features/conversations/hooks/use-conversations";
import { useThreadActions } from "@/features/conversations/hooks/use-thread-actions";
import { hasPromptList } from "@/features/conversations/lib/thread-prompts";
import { THREAD_SCOPE } from "@/features/conversations/lib/thread-tools";
import { useCommandRunner } from "@/features/preview/hooks/use-command-runner";
import { ViewerNote } from "@/features/members/components/viewer-note";
import { useProjectAccess } from "@/features/members/hooks/use-project-access";

import { keepEscapeForComment } from "../lib/review-comments";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { useAgentRoute } from "../hooks/use-agent-route";
import { useIsDesktop } from "../hooks/use-media-query";
import { agentHref } from "../lib/routes";
import { openOverview, useAgentUiStore } from "../store/use-agent-ui-store";
import { AgentHeader } from "./agent-header";
import { NewThreadState } from "./new-thread-state";
import { OverviewAside } from "./overview-aside";
import { OverviewPanel } from "./overview-panel";

/**
 * The Agent layout for one project: a centred new-thread hero, or the
 * thread timeline with the composer at the foot; the Overview panel on the
 * right (a bottom sheet on phones). This tab also runs the agent's commands.
 */
export const AgentWorkspace = ({
  projectId,
}: {
  projectId: Id<"projects">;
}) => {
  const router = useRouter();
  const { threadId, runId, messageId } = useAgentRoute();
  const isDesktop = useIsDesktop();
  const overviewOpen = useAgentUiStore((s) => s.overviewOpen);
  const mobileOverviewOpen = useAgentUiStore((s) => s.mobileOverviewOpen);
  const overviewView = useAgentUiStore((s) => s.overviewView);
  const setOverviewOpen = useAgentUiStore((s) => s.setOverviewOpen);
  const setMobileOverviewOpen = useAgentUiStore((s) => s.setMobileOverviewOpen);
  const newThreadOnBranch = useAgentUiStore((s) => s.newThreadOnBranch);
  const setNewThreadOnBranch = useAgentUiStore((s) => s.setNewThreadOnBranch);
  const { runtime, load: loadRuntime } = useCommandRunner(projectId);
  const [reviewRun, setReviewRun] = useState<{
    thread: Id<"conversations"> | null;
    run: Id<"messages"> | null;
  }>({ thread: threadId, run: runId });
  const [linkedRun, setLinkedRun] = useState(runId);
  if (runId !== linkedRun) {
    setLinkedRun(runId);
    if (runId) setReviewRun({ thread: threadId, run: runId });
  }

  const project = useQuery(api.projects.getById, { id: projectId });
  const conversation = useConversation(threadId);
  const thread = useThreadMessages(threadId);
  const runs = useQuery(
    api.checkpoints.runsByConversation,
    threadId ? { conversationId: threadId } : "skip",
  );
  const actions = useThreadActions({
    projectId,
    conversationId: threadId,
    onConversationCreated: (id) =>
      router.replace(agentHref(projectId, { thread: id })),
    onBranch: newThreadOnBranch,
    threadModel: conversation?.modelRef,
  });
  /** The second model a new thread's task also goes to. */
  const [compareWith, setCompareWith] = useState<string | null>(null);

  // The selected run belongs to the thread it was picked in.
  const selectedRun = reviewRun.thread === threadId ? reviewRun.run : null;
  const running = thread.messages.some((m) => m.status === "processing");
  const panelOpen = isDesktop ? overviewOpen : mobileOverviewOpen;
  const setPanelOpen = isDesktop ? setOverviewOpen : setMobileOverviewOpen;

  // A "Review" link (?run=) opens the Overview on that run's changes.
  useEffect(() => {
    if (runId) openOverview("changes", isDesktop);
  }, [runId, isDesktop]);

  const review = (messageId: Id<"messages">) => {
    setReviewRun({ thread: threadId, run: messageId });
    openOverview("changes", isDesktop);
  };

  const panel = (variant: "panel" | "sheet") =>
    project && (
      <OverviewPanel
        variant={variant}
        project={project}
        threadId={threadId}
        threadTitle={conversation?.title}
        issue={conversation?.issue}
        review={conversation?.review}
        thread={thread}
        runs={runs}
        runId={selectedRun}
        onRunChange={(run) => setReviewRun({ thread: threadId, run })}
        runtime={runtime}
        onLoadRuntime={loadRuntime}
        onClose={() => setPanelOpen(false)}
      />
    );

  const { canEdit } = useProjectAccess(projectId);
  const composer = !canEdit ? (
    <ViewerNote projectId={projectId} />
  ) : (
    <Composer
      projectId={projectId}
      density="roomy"
      running={running}
      threadId={threadId}
      messages={thread.messages}
      modelRef={actions.chatModel}
      onModelChange={actions.setChatModel}
      onSubmit={(submission) =>
        !threadId && compareWith
          ? actions.sendToBoth(submission, compareWith)
          : actions.send(submission)
      }
      onStop={() => void actions.stop()}
      startsOnBranch={newThreadOnBranch || compareWith !== null}
      onNewThread={() => router.push(agentHref(projectId))}
      onCompact={actions.compact}
    />
  );

  return (
    <>
      <AgentHeader
        project={project}
        threadId={threadId}
        threadTitle={conversation?.title}
        threadTools={{
          find: thread.messages.length > 0,
          prompts: hasPromptList(thread),
        }}
        overview={{ open: panelOpen, onToggle: () => setPanelOpen(!panelOpen) }}
      >
        {threadId && (
          <ThreadBranchChip
            conversationId={threadId}
            onOpen={() => openOverview("changes", isDesktop)}
          />
        )}
      </AgentHeader>
      <div className="flex min-h-0 flex-1">
        <main
          {...{ [THREAD_SCOPE]: "" }}
          className="flex min-w-0 flex-1 flex-col"
        >
          {threadId ? (
            <>
              <ComparisonBar projectId={projectId} threadId={threadId} />
              <ThreadTimeline
                thread={thread}
                density="roomy"
                retryingId={actions.retryingId}
                onRetry={(messageId, mode) =>
                  void actions.retry(messageId, mode)
                }
                onReview={review}
                onStop={canEdit ? () => void actions.stop() : undefined}
                focusMessageId={messageId}
                onFocused={() =>
                  router.replace(
                    agentHref(projectId, { thread: threadId ?? undefined }),
                    { scroll: false },
                  )
                }
                reviewingId={
                  panelOpen && overviewView === "changes"
                    ? (selectedRun ?? runs?.[0]?.messageId)
                    : null
                }
                emptyState={null}
              />
              <div className="mx-auto flex w-full max-w-3xl shrink-0 flex-col px-3 pb-3 sm:px-6 sm:pb-4">
                {composer}
              </div>
            </>
          ) : (
            <div className="min-h-0 flex-1 overflow-y-auto">
              <NewThreadState
                canEdit={canEdit}
                project={project}
                composer={composer}
                onSend={(prompt) =>
                  void actions.send({ text: prompt, mode: "ask" })
                }
                onIssue={(issue) => void actions.startFromIssue(issue)}
                onPull={(pull) => void actions.reviewPull(pull)}
                onBranch={newThreadOnBranch}
                onBranchChange={setNewThreadOnBranch}
                chatModel={actions.chatModel}
                compareWith={compareWith}
                onCompareWithChange={setCompareWith}
              />
            </div>
          )}
        </main>

        {isDesktop && panelOpen && project && (
          <OverviewAside>{panel("panel")}</OverviewAside>
        )}
      </div>

      {!isDesktop && project && (
        <Drawer open={mobileOverviewOpen} onOpenChange={setMobileOverviewOpen}>
          <DrawerContent
            className="bg-sidebar h-[85dvh] max-h-[85dvh]! gap-0 overflow-hidden rounded-t-xl! border-0!"
            onEscapeKeyDown={keepEscapeForComment}
          >
            <DrawerTitle className="sr-only">Overview</DrawerTitle>
            <DrawerDescription className="sr-only">
              Summary, changes, files, terminal and preview for this thread
            </DrawerDescription>
            {panel("sheet")}
          </DrawerContent>
        </Drawer>
      )}
    </>
  );
};
