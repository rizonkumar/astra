"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { agentHref } from "@/features/agent/lib/routes";
import {
  getTabState,
  useEditorStore,
} from "@/features/editor/store/use-editor-store";
import { useFilePath } from "@/features/projects/hooks/use-files";

import type { Id } from "../../../../convex/_generated/dataModel";
import { DEFAULT_CONVERSATION_TITLE } from "../constants";
import {
  useProjectThreads,
  useRemoveConversation,
  useThreadMessages,
} from "../hooks/use-conversations";
import { useThreadActions } from "../hooks/use-thread-actions";
import { useComposerStore } from "../store/use-composer-store";
import { useThreadRequest } from "../store/use-thread-request";
import { Composer } from "./composer";
import { ConversationEmptyState } from "./conversation-empty-state";
import { ConversationHeader } from "./conversation-header";
import { PastConversationsDialog } from "./past-conversations-dialog";
import { ThreadTimeline } from "./thread-timeline";

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong.";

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
  const router = useRouter();
  const threadParam = useSearchParams().get("thread");
  const [selectedId, setSelectedId] = useState<Id<"conversations"> | null>(
    threadParam as Id<"conversations"> | null,
  );
  const [historyOpen, setHistoryOpen] = useState(false);
  // A clicked notification picks a thread without reloading the workspace.
  useEffect(
    () =>
      useThreadRequest.subscribe(({ thread }) => {
        if (thread?.projectId === projectId) setSelectedId(thread._id);
      }),
    [projectId],
  );

  const threads = useProjectThreads(projectId);
  const removeConversation = useRemoveConversation();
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
  });

  const running = thread.messages.some((m) => m.status === "processing");

  const handleDelete = async () => {
    if (!activeId) return;
    const remaining = threads.results.filter((c) => c._id !== activeId);
    setSelectedId(remaining[0]?._id ?? null);
    try {
      await removeConversation({ id: activeId });
    } catch (error) {
      toast.error(errorText(error));
    }
  };

  const loading = threads.status === "LoadingFirstPage";

  return (
    <section
      aria-label="Agent"
      className="bg-sidebar text-sidebar-foreground flex h-full min-h-0 w-full min-w-0 flex-col"
    >
      <ConversationHeader
        title={active?.title ?? DEFAULT_CONVERSATION_TITLE}
        canDelete={activeId !== null}
        onNew={() => void actions.newThread()}
        onShowHistory={() => setHistoryOpen(true)}
        onDelete={() => void handleDelete()}
      />

      <ThreadTimeline
        thread={loading ? { ...thread, isLoading: true } : thread}
        density="compact"
        retryingId={actions.retryingId}
        onRetry={(messageId, mode) => void actions.retry(messageId, mode)}
        onReview={(messageId) =>
          router.push(
            agentHref(projectId, {
              thread: activeId ?? undefined,
              run: messageId,
            }),
          )
        }
        emptyState={
          <ConversationEmptyState
            onPick={(prompt) =>
              void actions.send({
                text: prompt,
                mode: useComposerStore.getState().mode,
              })
            }
          />
        }
      />

      <div className="shrink-0 p-2 pt-0">
        <Composer
          projectId={projectId}
          density="compact"
          running={running}
          threadId={activeId}
          messages={thread.messages}
          modelRef={actions.chatModel}
          onModelChange={actions.setChatModel}
          onSubmit={actions.send}
          onStop={() => void actions.stop()}
          activeFilePath={activeFilePath}
          onNewThread={() => void actions.newThread()}
          onCompact={actions.compact}
        />
      </div>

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
