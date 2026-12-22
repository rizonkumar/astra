"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { usePendingMcpOff } from "@/features/mcp/store/use-pending-mcp-off";
import { useAiSettings } from "@/features/settings/hooks/use-ai-settings";
import {
  issuePrompt,
  type IssueSummary,
} from "@/features/source-control/lib/issues";

import type { Id } from "../../../../convex/_generated/dataModel";
import type { AgentMode, ComposerSubmission } from "../types";
import { DEFAULT_CONVERSATION_TITLE } from "../constants";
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
  const {
    sendMessage,
    retryMessage,
    cancelProject,
    cancelConversation,
    compactConversation,
  } = useAgentActions();
  const { chatModel, setChatModel } = useAiSettings();

  /**
   * The thread a send is creating, or created, while `conversationId` was
   * still null (the URL updates a moment later). A second send in that gap
   * (a double Enter, the hero's quick start plus the composer) goes into the
   * same thread instead of creating another one with the same message.
   */
  const pendingThread = useRef<{
    for: Id<"conversations"> | null;
    promise: Promise<Id<"conversations">>;
  } | null>(null);
  useEffect(() => {
    if (pendingThread.current && pendingThread.current.for !== conversationId) {
      pendingThread.current = null;
    }
  }, [conversationId]);

  const createThread = async (issue?: IssueSummary) => {
    const pending = usePendingMcpOff.getState();
    const mcpOff = pending.off[projectId] ?? [];
    const id = await createConversation({
      projectId,
      title: issue?.title.trim() || DEFAULT_CONVERSATION_TITLE,
      ...((onBranch || issue) && { onBranch: true }),
      ...(issue && { issueNumber: issue.number }),
      ...(mcpOff.length > 0 && { mcpOff }),
    });
    pending.take(projectId);
    onConversationCreated(id);
    return id;
  };
  const startConversation = () => {
    const current = pendingThread.current;
    if (current && current.for === conversationId) return current.promise;
    const promise = createThread();
    pendingThread.current = { for: conversationId, promise };
    promise.catch(() => {
      if (pendingThread.current?.promise === promise) {
        pendingThread.current = null;
      }
    });
    return promise;
  };

  const newThread = async () => {
    // "New thread" always starts a fresh one.
    pendingThread.current = null;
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

  /** Starts the agent on a GitHub issue, in a new thread on its own branch. */
  const startingIssue = useRef(false);
  const startFromIssue = async (issue: IssueSummary) => {
    if (startingIssue.current) return;
    startingIssue.current = true;
    try {
      const id = await createThread(issue);
      await sendMessage({
        conversationId: id,
        message: issuePrompt(issue),
        modelRef: chatModel,
        mode: "agent",
      });
    } catch (error) {
      toast.error(errorText(error));
    } finally {
      startingIssue.current = false;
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

  /** Summarises the thread so far; a second call while one runs is ignored. */
  const compacting = useRef(false);
  const compact = () => {
    if (!conversationId) {
      toast("There's nothing to summarise yet");
      return;
    }
    if (compacting.current) return;
    compacting.current = true;
    const request = compactConversation({
      conversationId,
      modelRef: chatModel,
    }).finally(() => {
      compacting.current = false;
    });
    toast.promise(request, {
      loading: "Summarising the thread…",
      success: "Thread summarised",
      error: errorText,
    });
  };

  return {
    chatModel,
    setChatModel: (modelRef: string) => void setChatModel(modelRef),
    newThread,
    send,
    startFromIssue,
    retry,
    stop,
    compact,
    retryingId,
  };
};
