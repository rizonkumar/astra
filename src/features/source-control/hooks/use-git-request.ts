"use client";

import { useEffect, useState } from "react";

import { errorMessage, getGit } from "../lib/client";

interface Result<T> {
  key: string;
  data?: T;
  error?: string;
}

/**
 * GETs `/api/git/<path>` whenever the path or params change (pass null to
 * skip). `refresh` refetches while keeping the current data on screen.
 */
export const useGitRequest = <T>(
  path: string,
  params: Record<string, string> | null,
) => {
  const key = params ? `${path}?${new URLSearchParams(params)}` : null;
  const [result, setResult] = useState<Result<T> | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    const [route, query] = key.split("?");
    getGit<T>(
      route,
      Object.fromEntries(new URLSearchParams(query)),
      controller.signal,
    )
      .then((data) => setResult({ key, data }))
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setResult({ key, error: errorMessage(error) });
        }
      });
    return () => controller.abort();
  }, [key, version]);

  const current = result?.key === key ? result : null;
  return {
    data: current?.data,
    error: current?.error,
    loading: Boolean(key) && !current,
    refresh: () => setVersion((value) => value + 1),
  };
};
