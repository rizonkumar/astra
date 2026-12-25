"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";

import type { AvailableModelsResponse } from "@/lib/ai/model-ref";
import { errorText } from "@/lib/error-text";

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
let inflight: Promise<AvailableModelsResponse | null> | null = null;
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

/**
 * Re-fetches available models. Concurrent calls share one request. Resolves
 * with the fresh data, or null when the request failed.
 */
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
      const data = (await response.json()) as AvailableModelsResponse;
      setState({ data, error: null, isLoading: false, checkedAt: Date.now() });
      return data;
    })
    .catch((error: unknown) => {
      setState({
        error: errorText(error, "Couldn't load models"),
        isLoading: false,
      });
      return null;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
};

/**
 * Re-fetches after a key or address changed. A request that was already going
 * may have read the old one, so this waits for it and asks again.
 */
export const refreshAfterChange = async () => {
  await inflight;
  return refreshAvailableModels();
};

/** What the last request found, or null before the first one settled. */
export const getAvailableModels = () => state.data;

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
