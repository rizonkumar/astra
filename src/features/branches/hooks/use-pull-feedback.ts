"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { Id } from "../../../../convex/_generated/dataModel";
import type { PullFeedback } from "../lib/pull-feedback";

const URL = "/api/branches/pull-request/feedback";

const readJson = async <T>(response: Response): Promise<T> => {
  const data = (await response.json().catch(() => null)) as
    (T & { error?: string }) | null;
  if (!response.ok || !data) {
    throw new Error(data?.error ?? "Something went wrong. Please try again.");
  }
  return data;
};

/** While checks run they are read again this often, and slower once settled. */
const PENDING_POLL_MS = 20_000;
const SETTLED_POLL_MS = 120_000;

/** A pull request's checks and comments, kept fresh while the tab is visible. */
export const usePullFeedback = (branchId: Id<"branches">) => {
  const [data, setData] = useState<PullFeedback | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const request = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    try {
      const next = await readJson<PullFeedback>(
        await fetch(`${URL}?${new URLSearchParams({ branchId })}`, {
          signal: controller.signal,
        }),
      );
      setData(next);
      setError(null);
    } catch (failure) {
      if (controller.signal.aborted) return;
      setError(
        failure instanceof Error ? failure.message : "Something went wrong.",
      );
    } finally {
      if (request.current === controller) setLoading(false);
    }
  }, [branchId]);

  useEffect(() => {
    // Off the effect's own turn, so mounting doesn't render twice in a row.
    const first = setTimeout(() => void refresh(), 0);
    return () => {
      clearTimeout(first);
      request.current?.abort();
    };
  }, [refresh]);

  const pending = data?.checks.some((check) => check.state === "pending");
  useEffect(() => {
    const timer = setInterval(
      () => {
        if (document.visibilityState === "visible") void refresh();
      },
      pending ? PENDING_POLL_MS : SETTLED_POLL_MS,
    );
    return () => clearInterval(timer);
  }, [pending, refresh]);

  /** The message for the agent about the picked checks and comments. */
  const writePrompt = async (ids: string[]) => {
    const { prompt } = await readJson<{ prompt: string }>(
      await fetch(URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ branchId, ids }),
      }),
    );
    return prompt;
  };

  return { data, error, loading, refresh, writePrompt };
};
