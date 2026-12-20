"use client";

import { useState } from "react";
import { toast } from "sonner";

import { usePendingMcpOff } from "@/features/mcp/store/use-pending-mcp-off";
import { useAiSettings } from "@/features/settings/hooks/use-ai-settings";

import type { Id } from "../../../../convex/_generated/dataModel";
import type { AgentMode } from "../types";
import { DEFAULT_CONVERSATION_TITLE } from "../constants";
import type { ComposerSubmission } from "../components/composer";
import { useAgentActions } from "./use-agent-actions";
import { useCreateConversation } from "./use-conversations";

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong.";

/**
 * Send / retry / stop for one thread, shared by the editor's agent panel and
 * the Agent layout. Sending without a thread creates one first.
 */
export const useThreadActions = ({
  projectId,
  conversationId,
  onConversationCreated,
  onBranch = false,
}: {
  projectId: Id<"projects">;
  conversationId: Id<"conversations"> | null;
  onConversationCreated: (id: Id<"conversations">) => void;
  /** New threads run on their own branch (the Agent layout's default). */
  onBranch?: boolean;
}) => {
  const [retryingId, setRetryingId] = useState<Id<"messages"> | null>(null);
  const createConversation = useCreateConversation();
  const { sendMessage, retryMessage, cancelProject, cancelConversation } =
    useAgentActions();
  const { chatModel, setChatModel } = useAiSettings();

  const startConversation = async () => {
    const pending = usePendingMcpOff.getState();
    const mcpOff = pending.off[projectId] ?? [];
    const id = await createConversation({
      projectId,
      title: DEFAULT_CONVERSATION_TITLE,
      ...(onBranch && { onBranch: true }),
      ...(mcpOff.length > 0 && { mcpOff }),
    });
    pending.take(projectId);
    onConversationCreated(id);
    return id;
  };

  const newThread = async () => {
    try {
      return await startConversation();
    } catch (error) {
      toast.error(errorText(error));
      return null;
    }
  };

  const send = async ({
    text,
    mode,
    context,
    attachments,
  }: ComposerSubmission) => {
    try {
      const id = conversationId ?? (await startConversation());
      await sendMessage({
        conversationId: id,
        message: text,
        modelRef: chatModel,
        mode,
        context,
        attachments,
      });
      return true;
    } catch (error) {
      toast.error(errorText(error));
      return false;
    }
  };

  /** Runs a reply again with the current model, optionally in another mode. */
  const retry = async (messageId: Id<"messages">, mode?: AgentMode) => {
    setRetryingId(messageId);
    try {
      await retryMessage({ messageId, modelRef: chatModel, mode });
    } catch (error) {
      toast.error(errorText(error));
    } finally {
      setRetryingId(null);
    }
  };

  /** Stops this thread's run only; other threads keep running. */
  const stop = async () => {
    try {
      await (conversationId
        ? cancelConversation(conversationId)
        : cancelProject(projectId));
    } catch (error) {
      toast.error(errorText(error));
    }
  };

  return {
    chatModel,
    setChatModel: (modelRef: string) => void setChatModel(modelRef),
    newThread,
    send,
    retry,
    stop,
    retryingId,
  };
};
