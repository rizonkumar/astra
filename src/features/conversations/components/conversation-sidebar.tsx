"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import { idFromUrl } from "@/features/agent/lib/routes";
import { useSeenThreads } from "@/features/agent/lib/thread-state";
import {
  getTabState,
  useEditorStore,
} from "@/features/editor/store/use-editor-store";
import { useFilePath } from "@/features/projects/hooks/use-files";
import { useIsDesktop } from "@/features/projects/components/workspace/use-is-desktop";
import { useWorkspaceStore } from "@/features/projects/components/workspace/use-workspace-store";
import { openShareThread } from "@/features/sharing/store/use-share-thread-dialog";
import { useDeleteThread } from "@/features/trash/hooks/use-delete-thread";
import { ViewerNote } from "@/features/members/components/viewer-note";
import { useCanManageThread } from "@/features/members/hooks/use-people";
import { useProjectAccess } from "@/features/members/hooks/use-project-access";

import type { Id } from "../../../../convex/_generated/dataModel";
import { DEFAULT_CONVERSATION_TITLE } from "../constants";
import {
  useConversation,
  useProjectThreads,
  useThreadMessages,
} from "../hooks/use-conversations";
import { useThreadActions } from "../hooks/use-thread-actions";
import { hasPromptList } from "../lib/thread-prompts";
import { THREAD_SCOPE } from "../lib/thread-tools";
import { useComposerStore } from "../store/use-composer-store";
import { useThreadRequest } from "../store/use-thread-request";
import { Composer } from "./composer";
import { ConversationEmptyState } from "./conversation-empty-state";
import { ConversationHeader } from "./conversation-header";
import { useEditorReview } from "./editor-review";
import { PastConversationsDialog } from "./past-conversations-dialog";
import { ThreadTimeline } from "./thread-timeline";

/** Path of the file open in the editor, attached to prompts by default. */
const useActiveFilePath = (projectId: Id<"projects">) => {
  const activeTabId = useEditorStore(
    (store) => getTabState(store.tabs, projectId).activeTabId,
  );
  const segments = useFilePath(activeTabId);
  return segments?.length
    ? segments.map((segment) => segment.name).join("/")
    : null;
};

/**
 * The agent chat panel of the Editor layout. Fills its container's height and
 * works from ~280px wide up to full screen. `?thread=` picks the open thread.
 */
export const ConversationSidebar = ({
  projectId,
}: {
  projectId: Id<"projects">;
}) => {
  const params = useSearchParams();
  const threadParam = params.get("thread");
  const [selectedId, setSelectedId] = useState<Id<"conversations"> | null>(
    threadParam as Id<"conversations"> | null,
  );
  /** A message a link or the activity list asked for. */
  const [focusId, setFocusId] = useState(() =>
    idFromUrl<Id<"messages">>(params.get("message")),
  );
  const [historyOpen, setHistoryOpen] = useState(false);
  // A clicked notification picks a thread without reloading the workspace.
  useEffect(
    () =>
      useThreadRequest.subscribe(({ thread }) => {
        if (thread?.projectId !== projectId) return;
        setSelectedId(thread._id);
        setFocusId(thread.messageId ?? null);
      }),
    [projectId],
  );

  const threads = useProjectThreads(projectId);
  const deleteThread = useDeleteThread();
  const activeFilePath = useActiveFilePath(projectId);

  const active =
    threads.results.find((c) => c._id === selectedId) ??
    // Opening the panel lands on the latest thread that isn't archived.
    threads.results.find((c) => c.archivedAt === null);
  const activeId = selectedId ?? active?._id ?? null;
  const thread = useThreadMessages(activeId);
  const actions = useThreadActions({
    projectId,
    conversationId: activeId,
    onConversationCreated: setSelectedId,
    threadModel: active?.modelRef,
  });

  // Open in front of the reader: nothing in it is news to them any more.
  const isDesktop = useIsDesktop();
  const shown = useWorkspaceStore((store) =>
    isDesktop ? store.showAgent && !store.zen : store.mobilePane === "agent",
  );
  const updatedAt = useConversation(activeId)?.updatedAt;
  const markSeen = useSeenThreads((store) => store.markSeen);
  useEffect(() => {
    if (shown && activeId && updatedAt) markSeen(activeId, updatedAt);
  }, [shown, activeId, updatedAt, markSeen]);

  const { canEdit, isOwner } = useProjectAccess(projectId);
  const canManage = useCanManageThread(projectId, activeId);

  const running = thread.messages.some((m) => m.status === "processing");
  const editorReview = useEditorReview(projectId, activeId);

  const handleDelete = async () => {
    if (!activeId) return;
    const remaining = threads.results.filter((c) => c._id !== activeId);
    setSelectedId(remaining[0]?._id ?? null);
    if (!(await deleteThread(activeId))) setSelectedId(activeId);
  };

  const loading = threads.status === "LoadingFirstPage";

  return (
    <section
      aria-label="Agent"
      className="bg-sidebar text-sidebar-foreground flex h-full min-h-0 w-full min-w-0 flex-col"
    >
      <ConversationHeader
        title={active?.title ?? DEFAULT_CONVERSATION_TITLE}
        canDelete={canManage}
        onNew={canEdit ? () => void actions.newThread() : undefined}
        onShowHistory={() => setHistoryOpen(true)}
        onDelete={() => void handleDelete()}
        onShare={
          isOwner && activeId ? () => openShareThread(activeId) : undefined
        }
        threadId={thread.messages.length > 0 ? activeId : null}
        tools={{
          find: thread.messages.length > 0,
          prompts: hasPromptList(thread),
        }}
      />

      <div {...{ [THREAD_SCOPE]: "" }} className="flex min-h-0 flex-1 flex-col">
        <ThreadTimeline
          thread={loading ? { ...thread, isLoading: true } : thread}
          density="compact"
          retryingId={actions.retryingId}
          onRetry={(messageId, mode) => void actions.retry(messageId, mode)}
          onReview={editorReview.review}
          reviewingId={editorReview.reviewingId}
          focusMessageId={focusId}
          onFocused={() => setFocusId(null)}
          emptyState={
            canEdit ? (
              <ConversationEmptyState
                onPick={(prompt) =>
                  void actions.send({
                    text: prompt,
                    mode: useComposerStore.getState().mode,
                  })
                }
              />
            ) : (
              <p className="text-muted-foreground px-4 py-6 text-[13px]">
                No messages yet. What others ask the agent shows up here.
              </p>
            )
          }
        />

        <div className="shrink-0 p-2 pt-0">
          {canEdit ? (
            <Composer
              projectId={projectId}
              density="compact"
              running={running}
              threadId={activeId}
              resolving={!selectedId && loading}
              messages={thread.messages}
              modelRef={actions.chatModel}
              onModelChange={actions.setChatModel}
              onSubmit={actions.send}
              onStop={() => void actions.stop()}
              activeFilePath={activeFilePath}
              onNewThread={() => void actions.newThread()}
              onCompact={actions.compact}
            />
          ) : (
            <ViewerNote projectId={projectId} />
          )}
        </div>
      </div>

      {editorReview.sheet}

      <PastConversationsDialog
        threads={threads.results}
        canLoadMore={threads.status === "CanLoadMore"}
        onLoadMore={() => threads.loadMore(20)}
        activeId={activeId}
        open={historyOpen}
        onOpenChange={setHistoryOpen}
        onSelect={setSelectedId}
      />
    </section>
  );
};
