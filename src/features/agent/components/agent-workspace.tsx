"use client";

import { useQuery } from "convex/react";
import { ArrowUpRightIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { Composer } from "@/features/conversations/components/composer";
import { ThreadTimeline } from "@/features/conversations/components/thread-timeline";
import { STARTER_PROMPTS } from "@/features/conversations/constants";
import {
  useConversation,
  useThreadMessages,
} from "@/features/conversations/hooks/use-conversations";
import { useThreadActions } from "@/features/conversations/hooks/use-thread-actions";
import { useComposerStore } from "@/features/conversations/store/use-composer-store";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { useAgentRoute } from "../hooks/use-agent-route";
import { useIsDesktop } from "../hooks/use-media-query";
import { agentHref } from "../lib/routes";
import { useAgentUiStore } from "../store/use-agent-ui-store";
import { AgentHeader } from "./agent-header";
import { AgentTerminal } from "./agent-terminal";
import { ChangesPanel } from "./changes-panel";

const NewThreadState = ({
  projectName,
  onPick,
}: {
  projectName: string | undefined;
  onPick: (prompt: string) => void;
}) => (
  <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col justify-end gap-5 px-4 py-8 sm:px-6">
    <div className="flex flex-col gap-2">
      <h1 className="font-display text-[27px] font-semibold tracking-[-0.02em]">
        What should we build{projectName ? ` in ${projectName}` : ""}?
      </h1>
      <p className="text-muted-foreground text-[15px] leading-relaxed">
        Describe a feature, a fix, or a question. Agent mode plans and edits
        files; Ask mode only reads. Every change lands in Changes for review.
      </p>
    </div>
    <ul className="grid gap-1.5 sm:grid-cols-2" aria-label="Starter prompts">
      {STARTER_PROMPTS.map((prompt) => (
        <li key={prompt}>
          <button
            type="button"
            onClick={() => onPick(prompt)}
            className="border-border text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-ring group flex min-h-10 w-full items-center justify-between gap-2 rounded-sm border px-3 py-2 text-left text-[13px] transition-colors duration-(--duration-fast) focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            <span>{prompt}</span>
            <ArrowUpRightIcon
              aria-hidden
              className="size-3.5 shrink-0 opacity-0 transition-opacity group-hover:opacity-100"
            />
          </button>
        </li>
      ))}
    </ul>
  </div>
);

/**
 * The Agent layout for one project: thread timeline with a sticky composer,
 * and the Changes review panel (a sheet on small screens).
 */
export const AgentWorkspace = ({
  projectId,
}: {
  projectId: Id<"projects">;
}) => {
  const router = useRouter();
  const { threadId, runId } = useAgentRoute();
  const isDesktop = useIsDesktop();
  const changesOpen = useAgentUiStore((s) => s.changesOpen);
  const mobileChangesOpen = useAgentUiStore((s) => s.mobileChangesOpen);
  const setChangesOpen = useAgentUiStore((s) => s.setChangesOpen);
  const setMobileChangesOpen = useAgentUiStore((s) => s.setMobileChangesOpen);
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
  });

  // The selected run belongs to the thread it was picked in.
  const selectedRun = reviewRun.thread === threadId ? reviewRun.run : null;
  const running = thread.messages.some((m) => m.status === "processing");
  const pending = runs?.reduce((sum, run) => sum + run.pending, 0) ?? 0;
  const panelOpen = isDesktop ? changesOpen : mobileChangesOpen;
  const setPanelOpen = isDesktop ? setChangesOpen : setMobileChangesOpen;

  // A "Review" link (?run=) opens the Changes panel on that run.
  useEffect(() => {
    if (runId) setPanelOpen(true);
  }, [runId, setPanelOpen]);

  const review = (messageId: Id<"messages">) => {
    setReviewRun({ thread: threadId, run: messageId });
    setPanelOpen(true);
  };

  const panel = threadId && (
    <ChangesPanel
      projectId={projectId}
      conversationId={threadId}
      runs={runs}
      runId={selectedRun}
      onRunChange={(run) => setReviewRun({ thread: threadId, run })}
      onClose={() => setPanelOpen(false)}
    />
  );

  return (
    <>
      <AgentHeader
        project={project}
        threadId={threadId}
        threadTitle={conversation?.title}
        changes={
          threadId
            ? {
                count: pending,
                open: panelOpen,
                onToggle: () => setPanelOpen(!panelOpen),
              }
            : undefined
        }
      />
      <div className="flex min-h-0 flex-1">
        <main className="flex min-w-0 flex-1 flex-col">
          <ThreadTimeline
            thread={thread}
            density="roomy"
            retryingId={actions.retryingId}
            onRetry={(messageId) => void actions.retry(messageId)}
            onReview={review}
            reviewingId={
              panelOpen ? (selectedRun ?? runs?.[0]?.messageId) : null
            }
            emptyState={
              <NewThreadState
                projectName={project?.name}
                onPick={(prompt) =>
                  void actions.send({
                    text: prompt,
                    mode: useComposerStore.getState().mode,
                  })
                }
              />
            }
          />
          <div className="mx-auto flex w-full max-w-3xl shrink-0 flex-col gap-1.5 px-3 pb-3 sm:px-6 sm:pb-4">
            <AgentTerminal key={projectId} projectId={projectId} />
            <Composer
              projectId={projectId}
              density="roomy"
              running={running}
              modelRef={actions.chatModel}
              onModelChange={actions.setChatModel}
              onSubmit={actions.send}
              onStop={() => void actions.stop()}
            />
          </div>
        </main>

        {isDesktop && panelOpen && panel && (
          <aside className="w-[min(44vw,40rem)] shrink-0 border-l">
            {panel}
          </aside>
        )}
      </div>

      {!isDesktop && panel && (
        <Sheet open={mobileChangesOpen} onOpenChange={setMobileChangesOpen}>
          <SheetContent
            side="right"
            className="w-full gap-0 p-0 sm:max-w-xl [&>button:last-child]:hidden"
          >
            <SheetTitle className="sr-only">Changes</SheetTitle>
            <SheetDescription className="sr-only">
              Review the files the agent changed
            </SheetDescription>
            {panel}
          </SheetContent>
        </Sheet>
      )}
    </>
  );
};
