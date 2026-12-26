"use client";

import { useMutation, useQuery } from "convex/react";
import { useCallback } from "react";

import { api } from "../../../../convex/_generated/api";
import {
  FALLBACK_MODEL_REFS,
  DEFAULT_REASONING_EFFORT,
  type ModelPurpose,
  type ProviderId,
  type ReasoningEffort,
} from "@/lib/ai/model-ref";

import {
  refreshAfterChange,
  refreshAvailableModels,
  useAvailableModels,
} from "./use-available-models";

export { refreshAvailableModels, useAvailableModels };

export interface AiSettingsUpdate {
  chatModel?: string | null;
  completionModel?: string | null;
  backupModel?: string | null;
  helpersEnabled?: boolean;
  helperModel?: string | null;
  autocompleteEnabled?: boolean;
  preferredLayout?: "editor" | "agent";
  ollamaBaseUrl?: string | null;
  reasoningEffort?: { modelRef: string; effort: ReasoningEffort };
}

const readError = async (response: Response) => {
  const body = (await response.json().catch(() => null)) as {
    error?: string;
  } | null;
  return body?.error ?? "Something went wrong. Try again.";
};

/**
 * The user's AI preferences with defaults resolved. `chatModel` and
 * `completionModel` are always a usable "<provider>:<model>" string.
 */
export const useAiSettings = () => {
  const settings = useQuery(api.settings.get);
  const { data: available } = useAvailableModels();
  const updateMutation = useMutation(api.settings.update);
  const removeKeyMutation = useMutation(api.settings.removeKey);

  const defaults = available?.defaults ?? FALLBACK_MODEL_REFS;

  const update = useCallback(
    async (patch: AiSettingsUpdate) => {
      await updateMutation(patch);
      if (patch.ollamaBaseUrl !== undefined) void refreshAfterChange();
    },
    [updateMutation],
  );

  const setModel = useCallback(
    (purpose: ModelPurpose, modelRef: string) =>
      update(
        purpose === "chat"
          ? { chatModel: modelRef }
          : { completionModel: modelRef },
      ),
    [update],
  );

  const setAutocompleteEnabled = useCallback(
    (enabled: boolean) => update({ autocompleteEnabled: enabled }),
    [update],
  );

  const setReasoningEffort = useCallback(
    (modelRef: string, effort: ReasoningEffort) =>
      update({ reasoningEffort: { modelRef, effort } }),
    [update],
  );

  const reasoningEfforts = settings?.reasoningEfforts;
  const getReasoningEffort = useCallback(
    (modelRef: string): ReasoningEffort =>
      reasoningEfforts?.[modelRef] ?? DEFAULT_REASONING_EFFORT,
    [reasoningEfforts],
  );

  /** Encrypts and stores a provider key server-side. Throws with a user-facing message. */
  const saveKey = useCallback(async (provider: ProviderId, apiKey: string) => {
    const response = await fetch("/api/settings/keys", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider, apiKey }),
    });
    if (!response.ok) throw new Error(await readError(response));
    const result = (await response.json()) as {
      hint: string;
      verified: boolean;
    };
    await refreshAfterChange();
    return result;
  }, []);

  const removeKey = useCallback(
    async (provider: ProviderId) => {
      await removeKeyMutation({ provider });
      await refreshAfterChange();
    },
    [removeKeyMutation],
  );

  return {
    isLoading: settings === undefined,
    chatModel: settings?.chatModel ?? defaults.chat,
    completionModel: settings?.completionModel ?? defaults.completion,
    /** Null while it is off. */
    backupModel: settings?.backupModel ?? null,
    helpersEnabled: settings?.helpersEnabled ?? true,
    /** Null runs helpers on the agent's own model. */
    helperModel: settings?.helperModel ?? null,
    autocompleteEnabled: settings?.autocompleteEnabled ?? true,
    ollamaBaseUrl: settings?.ollamaBaseUrl ?? null,
    keys: settings?.keys ?? [],
    defaults,
    update,
    setModel,
    setChatModel: (modelRef: string) => setModel("chat", modelRef),
    setCompletionModel: (modelRef: string) => setModel("completion", modelRef),
    setBackupModel: (modelRef: string | null) =>
      update({ backupModel: modelRef }),
    setHelpersEnabled: (enabled: boolean) =>
      update({ helpersEnabled: enabled }),
    setHelperModel: (modelRef: string | null) =>
      update({ helperModel: modelRef }),
    setAutocompleteEnabled,
    getReasoningEffort,
    setReasoningEffort,
    saveKey,
    removeKey,
  };
};
