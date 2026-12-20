"use client";

import { useState } from "react";
import { toast } from "sonner";

import {
  Conversation,
  ConversationContent,
  ConversationScrollButton,
} from "@/components/ai-elements/conversation";
import { Skeleton } from "@/components/ui/skeleton";
import { useAiSettings } from "@/features/settings/hooks/use-ai-settings";

import type { Doc, Id } from "../../../../convex/_generated/dataModel";
import { DEFAULT_CONVERSATION_TITLE } from "../constants";
import { useAgentActions } from "../hooks/use-agent-actions";
import {
  useConversations,
  useCreateConversation,
  useMessages,
  useRemoveConversation,
} from "../hooks/use-conversations";
import { ConversationEmptyState } from "./conversation-empty-state";
import { ConversationHeader } from "./conversation-header";
import { AssistantMessage, UserMessage } from "./message-item";
import { PastConversationsDialog } from "./past-conversations-dialog";
import { PromptComposer } from "./prompt-composer";

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong.";

/** Screen-reader announcement for the newest reply's state. */
const describeLatestReply = (message: Doc<"messages"> | undefined) => {
  switch (message?.status) {
    case "processing":
      return "Vela is working on a reply.";
    case "completed":
      return "Vela replied.";
    case "failed":
      return `Reply failed: ${message.error ?? "unknown error"}`;
    case "cancelled":
      return "Reply stopped.";
    default:
      return "";
  }
};

const MessageSkeleton = () => (
  <div className="flex flex-col gap-6 px-3 py-4" aria-hidden>
    <Skeleton className="h-10 w-full" />
    <div className="flex flex-col gap-2">
      <Skeleton className="h-3 w-20" />
      <Skeleton className="h-3 w-full" />
      <Skeleton className="h-3 w-4/5" />
    </div>
  </div>
);

/**
 * The agent chat panel for a project. Fills its container's height and works
 * from ~280px wide up to full screen.
 */
export const ConversationSidebar = ({
  projectId,
}: {
  projectId: Id<"projects">;
}) => {
  const [selectedId, setSelectedId] = useState<Id<"conversations"> | null>(
    null,
  );
  const [historyOpen, setHistoryOpen] = useState(false);
  const [retryingId, setRetryingId] = useState<Id<"messages"> | null>(null);

  const conversations = useConversations(projectId);
  const createConversation = useCreateConversation();
  const removeConversation = useRemoveConversation();
  const { sendMessage, retryMessage, cancelProject } = useAgentActions();
  const { chatModel, setChatModel } = useAiSettings();

  const active =
    conversations?.find((c) => c._id === selectedId) ?? conversations?.[0];
  const activeId = selectedId ?? active?._id ?? null;
  const messages = useMessages(activeId);

  const running = messages?.some((m) => m.status === "processing") ?? false;
  const latestReply = messages?.findLast((m) => m.role === "assistant");

  const startConversation = async () => {
    const id = await createConversation({
      projectId,
      title: DEFAULT_CONVERSATION_TITLE,
    });
    setSelectedId(id);
    return id;
  };

  const handleNew = async () => {
    try {
      await startConversation();
    } catch (error) {
      toast.error(errorText(error));
    }
  };

  const handleSubmit = async (text: string) => {
    try {
      const conversationId = activeId ?? (await startConversation());
      await sendMessage({ conversationId, message: text, modelRef: chatModel });
      return true;
    } catch (error) {
      toast.error(errorText(error));
      return false;
    }
  };

  const handleStop = async () => {
    try {
      await cancelProject(projectId);
    } catch (error) {
      toast.error(errorText(error));
    }
  };

  const handleRetry = async (messageId: Id<"messages">) => {
    setRetryingId(messageId);
    try {
      await retryMessage({ messageId, modelRef: chatModel });
    } catch (error) {
      toast.error(errorText(error));
    } finally {
      setRetryingId(null);
    }
  };

  const handleDelete = async () => {
    if (!activeId) return;
    const remaining = conversations?.filter((c) => c._id !== activeId);
    setSelectedId(remaining?.[0]?._id ?? null);
    try {
      await removeConversation({ id: activeId });
    } catch (error) {
      toast.error(errorText(error));
    }
  };

  const loading =
    conversations === undefined ||
    (activeId !== null && messages === undefined);
  const empty = !loading && (messages?.length ?? 0) === 0;

  return (
    <section
      aria-label="Agent"
      className="bg-sidebar text-sidebar-foreground flex h-full min-h-0 w-full min-w-0 flex-col"
    >
      <ConversationHeader
        title={active?.title ?? DEFAULT_CONVERSATION_TITLE}
        canDelete={activeId !== null}
        onNew={() => void handleNew()}
        onShowHistory={() => setHistoryOpen(true)}
        onDelete={() => void handleDelete()}
      />

      {loading ? (
        <div className="min-h-0 flex-1">
          <MessageSkeleton />
        </div>
      ) : empty ? (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <ConversationEmptyState
            onPick={(prompt) => void handleSubmit(prompt)}
          />
        </div>
      ) : (
        <Conversation>
          <ConversationContent>
            {messages?.map((message) =>
              message.role === "user" ? (
                <UserMessage key={message._id} message={message} />
              ) : (
                <AssistantMessage
                  key={message._id}
                  message={message}
                  retrying={retryingId === message._id}
                  onRetry={
                    message._id === latestReply?._id
                      ? () => void handleRetry(message._id)
                      : undefined
                  }
                />
              ),
            )}
          </ConversationContent>
          <ConversationScrollButton />
        </Conversation>
      )}

      <p aria-live="polite" className="sr-only">
        {describeLatestReply(latestReply)}
      </p>

      <div className="shrink-0 p-2 pt-0">
        <PromptComposer
          running={running}
          modelRef={chatModel}
          onModelChange={(modelRef) => void setChatModel(modelRef)}
          onSubmit={handleSubmit}
          onStop={() => void handleStop()}
        />
      </div>

      <PastConversationsDialog
        conversations={conversations ?? []}
        activeId={activeId}
        open={historyOpen}
        onOpenChange={setHistoryOpen}
        onSelect={setSelectedId}
      />
    </section>
  );
};
