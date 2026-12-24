import { useCallback } from "react";

import { ensureModel } from "@/features/onboarding/store/use-connect-model";

import type { Id } from "../../../../convex/_generated/dataModel";
import type { AgentMode, MessageAttachment, MessageContext } from "../types";

/**
 * Sends JSON and throws with the route's `{ error }` message on failure, and
 * its `code` when it has one.
 */
export const postJson = async <T>(
  url: string,
  body: unknown,
  method = "POST",
): Promise<T> => {
  const response = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await response.json().catch(() => null)) as
    (T & { error?: string; code?: string }) | null;
  if (!response.ok) {
    const message = data?.error ?? "Something went wrong. Please try again.";
    throw Object.assign(new Error(message), { code: data?.code });
  }
  return data as T;
};

/** `postJson` for what starts a run: asks for a key first when there is none. */
const postRun = async <T>(url: string, body: { modelRef?: string }) =>
  postJson<T>(url, { ...body, modelRef: await ensureModel(body.modelRef) });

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
      /** An earlier prompt this is an edited version of, and files it keeps. */
      reuse?: { messageId: Id<"messages">; storageIds: Id<"_storage">[] };
    }) => postRun<{ messageId: Id<"messages"> }>("/api/messages", input),
    [],
  );

  const retryMessage = useCallback(
    (input: {
      messageId: Id<"messages">;
      modelRef?: string;
      mode?: AgentMode;
    }) => postRun<{ messageId: Id<"messages"> }>("/api/messages/retry", input),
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

  /** Summarises a thread's messages so far into the agent's memory. */
  const compactConversation = useCallback(
    (input: { conversationId: Id<"conversations">; modelRef?: string }) =>
      postJson<{ messages: number }>("/api/messages/compact", input),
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
    compactConversation,
    answerQuestions,
  };
};
