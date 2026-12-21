import "server-only";

import { guardedFetch } from "@/lib/net/guarded-fetch";

export const DEFAULT_OLLAMA_BASE_URL = "http://localhost:11434";

/** The deployment's own Ollama (`OLLAMA_BASE_URL`), trusted as configured. */
export const serverOllamaBaseUrl = () =>
  (process.env.OLLAMA_BASE_URL?.trim() || DEFAULT_OLLAMA_BASE_URL).replace(
    /\/+$/,
    "",
  );

const originOf = (value: string) => {
  try {
    return new URL(value).origin;
  } catch {
    return undefined;
  }
};

/**
 * Fetch for every Ollama request. Never follows redirects. In production a
 * URL other than the server's own is a user's, so it goes through
 * `guardedFetch`, which checks the address the socket connects to and so
 * closes the gap between `resolveOllamaBaseUrl`'s DNS check and the request.
 */
export const ollamaFetch: typeof fetch = (input, init) => {
  let target: string;
  if (typeof input === "string") target = input;
  else target = input instanceof URL ? input.href : input.url;
  if (
    process.env.NODE_ENV === "production" &&
    originOf(target) !== originOf(serverOllamaBaseUrl())
  ) {
    return guardedFetch(input, init);
  }
  return fetch(input, { ...init, redirect: "error" });
};
