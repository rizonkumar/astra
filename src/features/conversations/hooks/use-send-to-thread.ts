"use client";

import { useQuery } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";

import { useAiSettings } from "@/features/settings/hooks/use-ai-settings";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { useAgentActions } from "./use-agent-actions";

/**
 * Sends the agent a message from outside the composer (review comments, a
 * pull request's failures). `write` may fetch the text first. Resolves true
 * once the run started; failures are toasted.
 */
export const useSendToThread = (
  conversationId: Id<"conversations"> | null | undefined,
) => {
  const { chatModel } = useAiSettings();
  // One of two tries at a task keeps the model it is trying.
  const thread = useQuery(
    api.conversations.getById,
    conversationId ? { id: conversationId } : "skip",
  );
  const { sendMessage } = useAgentActions();
  const [sending, setSending] = useState(false);

  const send = async (write: () => string | Promise<string>) => {
    if (!conversationId || sending) return false;
    setSending(true);
    try {
      await sendMessage({
        conversationId,
        message: await write(),
        modelRef: thread?.modelRef ?? chatModel,
        mode: "agent",
      });
      return true;
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Something went wrong.",
      );
      return false;
    } finally {
      setSending(false);
    }
  };

  return { send, sending };
};
