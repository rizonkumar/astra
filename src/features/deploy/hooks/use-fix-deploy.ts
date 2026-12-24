"use client";

import { useMutation } from "convex/react";
import { useState } from "react";

import { MAX_CONTEXT_SNIPPETS } from "@/features/conversations/constants";
import { useOpenThread } from "@/features/conversations/hooks/use-open-thread";
import { useComposerStore } from "@/features/conversations/store/use-composer-store";
import { useDraftStore } from "@/features/conversations/store/use-draft-store";
import type { ContextSnippet } from "@/features/conversations/types";
import { failureSnippet } from "@/features/editor/lib/agent-bridge";
import { errorText } from "@/lib/error-text";
import { toastError } from "@/features/settings/lib/toast-error";

import { api } from "../../../../convex/_generated/api";
import type { Doc } from "../../../../convex/_generated/dataModel";
import { deployFixRequest } from "../lib/failure";
import { useDeployDialog } from "../store/use-deploy-dialog";

/** `snippets` with this one, in place of an earlier one of the same name. */
export const withSnippet = (
  snippets: ContextSnippet[],
  snippet: ContextSnippet,
) =>
  [...snippets.filter(({ path }) => path !== snippet.path), snippet].slice(
    -MAX_CONTEXT_SNIPPETS,
  );

/**
 * "Fix with agent" for a failed deploy: like a failed command, the log is
 * attached and the request written in the composer, ready to send. It goes to
 * a thread of its own on the project's main files, which are what a deploy
 * publishes; the open thread may be on a branch or busy with something else.
 */
export const useFixDeploy = () => {
  const startFix = useMutation(api.deployments.startFix);
  const openThread = useOpenThread();
  const [starting, setStarting] = useState(false);

  /** Resolves true once the thread is open with the request in it. */
  const fix = async (deployment: Doc<"deployments">) => {
    if (starting) return false;
    setStarting(true);
    try {
      const { projectId } = deployment;
      const { title, output, request } = deployFixRequest(deployment);
      const threadId = await startFix({ id: deployment._id });
      const { fileName, code, fromLine, toLine } = failureSnippet(
        title,
        output,
      );
      // Saved drafts are read first, or this one would replace them all.
      if (!useDraftStore.persist.hasHydrated()) {
        await useDraftStore.persist.rehydrate();
      }
      useDraftStore.getState().update(threadId, (draft) => ({
        ...draft,
        snippets: withSnippet(draft.snippets, {
          path: fileName,
          code,
          fromLine,
          toLine,
        }),
      }));
      useComposerStore
        .getState()
        .setDraft({ text: request, mode: "agent", add: true, threadId });
      useDeployDialog
        .getState()
        .setFix({ projectId, deploymentId: deployment._id });
      openThread({ _id: threadId, projectId });
      return true;
    } catch (error) {
      toastError(errorText(error));
      return false;
    } finally {
      setStarting(false);
    }
  };

  return { fix, starting };
};
