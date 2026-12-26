"use client";

import { useAction, useMutation } from "convex/react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { usePendingMcpOff } from "@/features/mcp/store/use-pending-mcp-off";
import { ensureModel } from "@/features/onboarding/store/use-connect-model";
import { useAiSettings } from "@/features/settings/hooks/use-ai-settings";
import {
  pullReviewPrompt,
  type PullSummary,
} from "@/features/pull-review/lib/pulls";
import {
  issuePrompt,
  type IssueSummary,
} from "@/features/source-control/lib/issues";
import {
  settingsAction,
  toastError,
} from "@/features/settings/lib/toast-error";
import { errorText } from "@/lib/error-text";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import type { AgentMode, ComposerSubmission } from "../types";
import { DEFAULT_CONVERSATION_TITLE } from "../constants";
import { draftKey } from "../lib/drafts";
import { sendOrDiscard } from "../lib/send-or-discard";
import { useComposerStore } from "../store/use-composer-store";
import { moveExtras } from "../store/use-extra-files";
import { useAgentActions } from "./use-agent-actions";
import { useCreateConversation } from "./use-conversations";

const titleOf = (issue?: IssueSummary, pull?: PullSummary) => {
  if (pull) return `Review #${pull.number}: ${pull.title.trim()}`;
  return issue?.title.trim() || DEFAULT_CONVERSATION_TITLE;
};

/**
 * Send / retry / stop for one thread, shared by the editor's agent panel and
 * the Agent layout. Sending without a thread creates one first.
 */
export const useThreadActions = ({
  projectId,
  conversationId,
  onConversationCreated,
  onBranch = false,
  threadModel,
}: {
  projectId: Id<"projects">;
  conversationId: Id<"conversations"> | null;
  onConversationCreated: (id: Id<"conversations">) => void;
  /** New threads run on their own branch (the Agent layout's default). */
  onBranch?: boolean;
  /** The model this thread keeps using (one of two tries at a task). */
  threadModel?: string | null;
}) => {
  const [retryingId, setRetryingId] = useState<Id<"messages"> | null>(null);
  const createConversation = useCreateConversation();
  const discard = useMutation(api.forks.discard);
  const copyAttachment = useAction(api.conversations.copyAttachment);
  const {
    sendMessage,
    retryMessage,
    cancelProject,
    cancelConversation,
    compactConversation,
  } = useAgentActions();
  const settings = useAiSettings();
  /** Another model picked for a thread that has its own. */
  const [picked, setPicked] = useState<{
    for: Id<"conversations"> | null;
    modelRef: string;
  } | null>(null);
  const ownModel =
    threadModel && picked?.for === conversationId
      ? picked.modelRef
      : threadModel;
  const chatModel = ownModel ?? settings.chatModel;
  const setChatModel = (modelRef: string) => {
    if (threadModel) setPicked({ for: conversationId, modelRef });
    else {
      settings
        .setChatModel(modelRef)
        .catch(() => toast.error("Couldn't save the model. Try again."));
    }
  };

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

  const createThread = async ({
    issue,
    pull,
  }: { issue?: IssueSummary; pull?: PullSummary } = {}) => {
    const pending = usePendingMcpOff.getState();
    const mcpOff = pending.off[projectId] ?? [];
    const id = await createConversation({
      projectId,
      title: titleOf(issue, pull),
      // A review changes nothing, so it needs no branch.
      ...(((onBranch && !pull) || issue) && { onBranch: true }),
      ...(issue && { issueNumber: issue.number }),
      ...(pull && { reviewNumber: pull.number }),
      ...(mcpOff.length > 0 && { mcpOff }),
    });
    pending.take(projectId);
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
      const id = await startConversation();
      onConversationCreated(id);
      return id;
    } catch (error) {
      toastError(errorText(error));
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
      // Asked for before there is a thread, so that saying no leaves none.
      const modelRef = await ensureModel(chatModel);
      const id = conversationId ?? (await startConversation());
      await sendMessage({
        conversationId: id,
        message: text,
        modelRef,
        mode,
        context,
        attachments,
      });
      // Opened once the message is in it: until then the composer keeps the
      // text, and another try goes to the same thread.
      if (!conversationId) {
        moveExtras(draftKey(projectId, null), id);
        onConversationCreated(id);
      }
      return true;
    } catch (error) {
      toastError(errorText(error));
      return false;
    }
  };

  /**
   * Gives the same task to the chat model and to `otherModel`, each in a new
   * thread on its own branch, and opens the first.
   */
  const startingBoth = useRef(false);
  const sendToBoth = async (
    submission: ComposerSubmission,
    otherModel: string,
  ) => {
    if (startingBoth.current) return false;
    startingBoth.current = true;
    const { text, mode, context, attachments } = submission;
    const pending = usePendingMcpOff.getState();
    const mcpOff = pending.off[projectId] ?? [];
    const id = crypto.randomUUID();
    const start = async (modelRef: string, images: typeof attachments) => {
      const conversationId = await createConversation({
        projectId,
        title: DEFAULT_CONVERSATION_TITLE,
        comparison: { id, modelRef },
        ...(mcpOff.length > 0 && { mcpOff }),
      });
      await sendOrDiscard(
        conversationId,
        () =>
          sendMessage({
            conversationId,
            message: text,
            modelRef,
            mode,
            context,
            attachments: images,
          }),
        discard,
      );
      return conversationId;
    };
    try {
      const firstModel = (await ensureModel(chatModel)) ?? chatModel;
      const secondModel = (await ensureModel(otherModel)) ?? otherModel;
      if (firstModel === secondModel) {
        toast.error("Pick two different models to compare.");
        return false;
      }
      // Before either is sent: a sent image can't be copied any more.
      const copies =
        attachments &&
        (await Promise.all(
          attachments.map(async (image) => ({
            ...image,
            storageId: await copyAttachment({
              projectId,
              storageId: image.storageId,
            }),
          })),
        ));
      const first = await start(firstModel, attachments);
      pending.take(projectId);
      try {
        await start(secondModel, copies);
      } catch (error) {
        toastError(`The second model didn't start: ${errorText(error)}`);
      }
      moveExtras(draftKey(projectId, null), first);
      onConversationCreated(first);
      return true;
    } catch (error) {
      toastError(errorText(error));
      return false;
    } finally {
      startingBoth.current = false;
    }
  };

  /** Starts a thread about something on GitHub; a second click is ignored. */
  const starting = useRef(false);
  const startFrom = async (
    source: { issue?: IssueSummary; pull?: PullSummary },
    message: string,
    mode: AgentMode,
  ) => {
    if (starting.current) return;
    starting.current = true;
    let created: Id<"conversations"> | null = null;
    try {
      const modelRef = await ensureModel(chatModel);
      const id = await createThread(source);
      created = id;
      onConversationCreated(id);
      await sendMessage({ conversationId: id, message, modelRef, mode });
    } catch (error) {
      toastError(errorText(error));
      // The thread is open, so its message waits there to be sent.
      if (created) {
        useComposerStore
          .getState()
          .setDraft({ text: message, mode, add: true, threadId: created });
      }
    } finally {
      starting.current = false;
    }
  };
  /** The agent works on an issue, in a new thread on its own branch. */
  const startFromIssue = (issue: IssueSummary) =>
    startFrom({ issue }, issuePrompt(issue), "agent");
  /** The agent reads a pull request and drafts comments on it. */
  const reviewPull = (pull: PullSummary) =>
    startFrom({ pull }, pullReviewPrompt(pull), "ask");

  /** Runs a reply again with the current model, optionally in another mode. */
  const retry = async (messageId: Id<"messages">, mode?: AgentMode) => {
    setRetryingId(messageId);
    try {
      await retryMessage({ messageId, modelRef: chatModel, mode });
    } catch (error) {
      toastError(errorText(error));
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
      toastError(errorText(error));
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
      error: (error: unknown) => {
        const message = errorText(error);
        return { message, action: settingsAction(message) };
      },
    });
  };

  return {
    chatModel,
    setChatModel,
    newThread,
    send,
    sendToBoth,
    startFromIssue,
    reviewPull,
    retry,
    stop,
    compact,
    retryingId,
  };
};
