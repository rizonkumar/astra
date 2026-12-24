"use client";

import { useAction, useMutation } from "convex/react";
import { useEffect, useRef } from "react";
import { toast } from "sonner";

import { ensureModel } from "@/features/onboarding/store/use-connect-model";
import { toastError } from "@/features/settings/lib/toast-error";
import { errorText } from "@/lib/error-text";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { EMPTY_DRAFT } from "../lib/drafts";
import { editDraftKey } from "../lib/prompt-edit";
import { useDraftStore } from "../store/use-draft-store";
import { moveExtras } from "../store/use-extra-files";
import { usePromptEdit } from "../store/use-prompt-edit";
import type { AgentMode, Message } from "../types";
import { useAgentActions } from "./use-agent-actions";
import { useOpenThread } from "./use-open-thread";

/**
 * Sends an edited prompt: forks the thread up to it, then starts a run there
 * with the new text. When the message can't be sent the fork goes away again
 * and the edit stays open.
 */
export const useSendEdit = (message: Message) => {
  const fork = useAction(api.forks.fork);
  const discard = useMutation(api.forks.discard);
  const { sendMessage } = useAgentActions();
  const openThread = useOpenThread();
  const inFlight = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  return async ({
    mode,
    modelRef,
    kept,
  }: {
    mode: AgentMode;
    modelRef: string;
    kept: Id<"_storage">[];
  }) => {
    if (inFlight.current) return;
    inFlight.current = true;
    const { conversationId, _id: messageId } = message;
    const { patch, close } = usePromptEdit.getState();
    const key = editDraftKey(messageId);
    const draft = useDraftStore.getState().drafts[key] ?? EMPTY_DRAFT;
    patch(conversationId, messageId, { sending: true });

    const finish = (thread: {
      _id: Id<"conversations">;
      projectId: Id<"projects">;
    }) => {
      const stillHere = mounted.current;
      close(conversationId, messageId);
      useDraftStore.getState().update(key, () => EMPTY_DRAFT);
      moveExtras(key, thread._id);
      const title = "Sent in a new thread";
      const description = "The original thread stays as it was.";
      // Whoever looked at something else meanwhile stays there.
      if (stillHere) {
        openThread(thread);
        toast.success(title, { description });
      } else {
        toast.success(title, {
          description,
          action: { label: "Open", onClick: () => openThread(thread) },
        });
      }
    };

    let forked: Awaited<ReturnType<typeof fork>>["thread"] | null = null;
    try {
      // Asks for a key before anything is made.
      const usable = await ensureModel(modelRef);
      forked = (await fork({ messageId })).thread;
      await sendMessage({
        conversationId: forked._id,
        message: draft.text.trim(),
        modelRef: usable,
        mode,
        context:
          draft.paths.length > 0 || draft.snippets.length > 0
            ? { paths: draft.paths, snippets: draft.snippets }
            : undefined,
        attachments: draft.attachments.map(
          ({ storageId, mimeType, name, size }) => ({
            storageId,
            mimeType,
            name,
            size,
          }),
        ),
        reuse: { messageId, storageIds: kept },
      });
      finish(forked);
    } catch (error) {
      const gone = forked
        ? await discard({ threadId: forked._id }).catch(() => true)
        : true;
      // The message is saved there, only its run couldn't start: the reply
      // says why and can be tried again.
      if (forked && !gone) finish(forked);
      else {
        patch(conversationId, messageId, { sending: false });
        toastError(errorText(error, "Couldn't send the edited message."));
      }
    } finally {
      inFlight.current = false;
    }
  };
};
