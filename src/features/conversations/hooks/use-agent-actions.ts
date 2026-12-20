import { useCallback } from "react";

import type { Id } from "../../../../convex/_generated/dataModel";
import type { AgentMode, MessageAttachment, MessageContext } from "../types";

/** POSTs JSON and throws with the route's `{ error }` message on failure. */
const postJson = async <T>(url: string, body: unknown): Promise<T> => {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await response.json().catch(() => null)) as
    (T & { error?: string }) | null;
  if (!response.ok) {
    throw new Error(data?.error ?? "Something went wrong. Please try again.");
  }
  return data as T;
};

/** Client calls to the agent's API routes. Each throws a user-facing error. */
export const useAgentActions = () => {
  const sendMessage = useCallback(
    (input: {
      conversationId: Id<"conversations">;
      message: string;
      modelRef?: string;
      mode: AgentMode;
      context?: MessageContext;
      attachments?: MessageAttachment[];
      /** A Plan-mode reply whose plan this Agent run builds. */
      buildsPlan?: Id<"messages">;
    }) => postJson<{ messageId: Id<"messages"> }>("/api/messages", input),
    [],
  );

  const retryMessage = useCallback(
    (input: {
      messageId: Id<"messages">;
      modelRef?: string;
      mode?: AgentMode;
    }) => postJson<{ messageId: Id<"messages"> }>("/api/messages/retry", input),
    [],
  );

  const cancelProject = useCallback(
    (projectId: Id<"projects">) =>
      postJson<{ cancelledMessageIds: Id<"messages">[] }>(
        "/api/messages/cancel",
        { projectId },
      ),
    [],
  );

  /** Stops one thread's run; other threads keep running. */
  const cancelConversation = useCallback(
    (conversationId: Id<"conversations">) =>
      postJson<{ cancelledMessageIds: Id<"messages">[] }>(
        "/api/messages/cancel",
        { conversationId },
      ),
    [],
  );

  const answerQuestions = useCallback(
    (input: { messageId: Id<"messages">; answers: (string | null)[] }) =>
      postJson<{ ok: true }>("/api/messages/answer", input),
    [],
  );

  return {
    sendMessage,
    retryMessage,
    cancelProject,
    cancelConversation,
    answerQuestions,
  };
};
