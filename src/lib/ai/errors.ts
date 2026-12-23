import "server-only";

import { APICallError, RetryError } from "ai";

import { HttpError } from "@/lib/api/route";

import {
  NO_TOOLS_MESSAGE,
  PROVIDER_CATALOG,
  type ProviderId,
} from "./model-ref";

/**
 * The user's AI setup can't serve the request (no key, unknown model, Ollama
 * URL not allowed…). The message is safe to show as-is. Extends `HttpError`
 * so `handleRoute` turns it into a 400 automatically.
 */
export class AiConfigError extends HttpError {
  constructor(
    message: string,
    public readonly provider?: ProviderId,
  ) {
    super(400, message);
    this.name = "AiConfigError";
  }
}

const unwrap = (error: unknown): unknown =>
  RetryError.isInstance(error) ? error.lastError : error;

/** Network failures that mean "nothing is listening / can't get there". */
const CONNECTION_CODES = new Set([
  "ECONNREFUSED",
  "ENOTFOUND",
  "ECONNRESET",
  "ETIMEDOUT",
  "EHOSTUNREACH",
]);

/** Follows `cause` (and `AggregateError` members) looking for a connection error code. */
const isConnectionFailure = (error: unknown, depth = 0): boolean => {
  if (typeof error !== "object" || error === null || depth > 4) return false;
  if ("code" in error && CONNECTION_CODES.has(String(error.code))) return true;
  if (error instanceof AggregateError) {
    if (error.errors.some((inner) => isConnectionFailure(inner, depth + 1))) {
      return true;
    }
  }
  return "cause" in error && isConnectionFailure(error.cause, depth + 1);
};

type AiErrorDescription = { status: number; message: string };

/** A provider's HTTP failure as a status + message, or null when not recognized. */
const describeApiCallError = (
  cause: APICallError,
  label: string,
): AiErrorDescription | null => {
  const status = cause.statusCode;
  const text = `${cause.message} ${cause.responseBody ?? ""}`;
  // Ollama: "registry.ollama.ai/library/phi3:latest does not support tools".
  if (/does not support tools/i.test(text)) {
    return { status: 400, message: NO_TOOLS_MESSAGE };
  }
  if (
    status === 402 ||
    /insufficient_quota|credit balance|out of credits/i.test(text) ||
    // A 429 also mentions billing when it is only a limit per minute.
    ((status === 400 || status === 403) && /billing/i.test(text))
  ) {
    return {
      status: 400,
      message: `Your ${label} account has no credit left, or billing isn't set up. Add credit there, or switch models in Settings → Models.`,
    };
  }
  if (
    status === 401 ||
    status === 403 ||
    // Google answers 400 to a wrong key.
    (status === 400 && /api[ _]key (?:not valid|invalid)/i.test(text))
  ) {
    return {
      status: 400,
      message: `${label} rejected the API key. Update it in Settings → Providers.`,
    };
  }
  if (status === 429) {
    return {
      status: 429,
      message: `${label} rate limit or quota reached. Wait a moment or switch models in Settings → Models.`,
    };
  }
  if (status === 404) {
    return {
      status: 400,
      message: `${label} doesn't recognize this model. Pick another one in Settings → Models.`,
    };
  }
  if (status === 400 && /context|too long|token/i.test(text)) {
    return {
      status: 413,
      message: "This request is too large for the selected model.",
    };
  }
  if (status !== undefined && status >= 500) {
    return {
      status: 502,
      message: `${label} is having trouble right now. Try again shortly.`,
    };
  }
  return null;
};

/**
 * Maps provider failures to a status + message safe to show the user, or
 * null when the error isn't a recognized provider/config failure.
 */
export const describeAiError = (
  error: unknown,
  provider?: ProviderId,
): AiErrorDescription | null => {
  const cause = unwrap(error);
  const label = provider ? PROVIDER_CATALOG[provider].label : "The AI provider";

  if (cause instanceof AiConfigError) {
    return { status: cause.status, message: cause.message };
  }
  if (APICallError.isInstance(cause)) {
    const described = describeApiCallError(cause, label);
    if (described) return described;
  }
  if (
    provider === "ollama" &&
    (isConnectionFailure(cause) || isConnectionFailure(error))
  ) {
    return {
      status: 502,
      message:
        "Couldn't reach Ollama. Start it by running ollama serve in a terminal.",
    };
  }
  return null;
};

/** User-facing message for any AI failure (used where an error must be stored, e.g. agent messages). */
export const toFriendlyAiMessage = (error: unknown, provider?: ProviderId) =>
  describeAiError(error, provider)?.message ??
  "The model request failed. Please try again.";

/** Converts recognized provider failures into an `HttpError`; leaves others untouched. */
export const toAiHttpError = (error: unknown, provider?: ProviderId) => {
  const described = describeAiError(error, provider);
  return described ? new HttpError(described.status, described.message) : error;
};
