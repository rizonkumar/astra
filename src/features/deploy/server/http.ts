/**
 * Shared request plumbing for the hosting APIs. `fetch` is passed in so the
 * clients can be tested against a mocked network. Tokens only ever go in the
 * Authorization header and are never part of an error message.
 */

import "server-only";

import { redactSecrets } from "@/lib/redact-secrets";

import { cutText } from "../../../../convex/lib/text";

export type Fetch = typeof fetch;

/** A host answered with an error, with a message safe to show the user. */
export class DeployApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
  ) {
    super(message);
    this.name = "DeployApiError";
  }

  /** The token is missing, wrong or lacks access. */
  get isAuth() {
    return this.status === 401 || this.status === 403;
  }

  /** Worth retrying: network failures (status 0), rate limits and server errors. */
  get isTransient() {
    return this.status === 0 || this.status === 429 || this.status >= 500;
  }
}

const REQUEST_TIMEOUT_MS = 60_000;
const MAX_ERROR_CHARS = 300;

/** Pulls `{ error: { message } }` (Vercel) or `{ message }` (Netlify). */
const readErrorMessage = async (response: Response) => {
  try {
    const body = (await response.json()) as {
      error?: { message?: string; code?: string } | string;
      message?: string;
      code?: string;
    };
    if (typeof body.error === "object" && body.error?.message) {
      return { message: body.error.message, code: body.error.code };
    }
    if (typeof body.error === "string") return { message: body.error };
    if (body.message) return { message: body.message, code: body.code };
  } catch {
    // Not JSON.
  }
  return { message: response.statusText || `HTTP ${response.status}` };
};

export const requestJson = async <T>(
  fetchFn: Fetch,
  label: string,
  url: string,
  token: string,
  init: RequestInit & { headers?: Record<string, string> } = {},
): Promise<T> => {
  let response: Response;
  try {
    response = await fetchFn(url, {
      ...init,
      headers: { ...init.headers, Authorization: `Bearer ${token}` },
      signal: init.signal ?? AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      cache: "no-store",
      // The Authorization header must never follow a redirect elsewhere.
      redirect: "error",
    });
  } catch {
    throw new DeployApiError(0, `Couldn't reach ${label}. Try again.`);
  }
  if (!response.ok) {
    const { message, code } = await readErrorMessage(response);
    throw new DeployApiError(
      response.status,
      `${label}: ${cutText(redactSecrets(message, [token]), 0, MAX_ERROR_CHARS)}`,
      code,
    );
  }
  return (await response.json()) as T;
};
