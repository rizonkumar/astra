"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";

import type { AvailableModelsResponse } from "@/lib/ai/model-ref";

interface ModelsState {
  data: AvailableModelsResponse | null;
  error: string | null;
  isLoading: boolean;
  /** When the last request settled (ms epoch), for "Checked 2m ago". */
  checkedAt: number | null;
}

/**
 * One shared cache for `GET /api/models` so every picker, the status bar and
 * the settings dialog see the same data and refresh together.
 */
let state: ModelsState = {
  data: null,
  error: null,
  isLoading: false,
  checkedAt: null,
};
let inflight: Promise<void> | null = null;
const listeners = new Set<() => void>();

const setState = (next: Partial<ModelsState>) => {
  state = { ...state, ...next };
  listeners.forEach((listener) => listener());
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

const getSnapshot = () => state;

const SERVER_SNAPSHOT: ModelsState = {
  data: null,
  error: null,
  isLoading: true,
  checkedAt: null,
};
const getServerSnapshot = () => SERVER_SNAPSHOT;

/** Re-fetches available models. Concurrent calls share one request. */
export const refreshAvailableModels = () => {
  if (inflight) return inflight;
  setState({ isLoading: true });
  inflight = fetch("/api/models", { cache: "no-store" })
    .then(async (response) => {
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(body?.error ?? "Couldn't load models");
      }
      setState({
        data: (await response.json()) as AvailableModelsResponse,
        error: null,
      });
    })
    .catch((error: unknown) => {
      setState({
        error: error instanceof Error ? error.message : "Couldn't load models",
      });
    })
    .finally(() => {
      inflight = null;
      setState({ isLoading: false, checkedAt: Date.now() });
    });
  return inflight;
};

/** Available models + provider status for the signed-in user. Fetches on first use. */
export const useAvailableModels = () => {
  const snapshot = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot,
  );

  useEffect(() => {
    if (!state.data && !state.error && !inflight) void refreshAvailableModels();
  }, []);

  const refresh = useCallback(() => refreshAvailableModels(), []);

  return { ...snapshot, refresh };
};
