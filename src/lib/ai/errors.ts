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

const isConnectionRefused = (error: unknown) => {
  const cause = error instanceof Error ? error.cause : undefined;
  return (
    typeof cause === "object" &&
    cause !== null &&
    "code" in cause &&
    (cause.code === "ECONNREFUSED" || cause.code === "ENOTFOUND")
  );
};

/**
 * Maps provider failures to a status + message safe to show the user, or
 * null when the error isn't a recognized provider/config failure.
 */
export const describeAiError = (
  error: unknown,
  provider?: ProviderId,
): { status: number; message: string } | null => {
  const cause = unwrap(error);
  const label = provider ? PROVIDER_CATALOG[provider].label : "The AI provider";

  if (cause instanceof AiConfigError) {
    return { status: cause.status, message: cause.message };
  }

  if (APICallError.isInstance(cause)) {
    const status = cause.statusCode;
    // Ollama: "registry.ollama.ai/library/phi3:latest does not support tools".
    if (
      /does not support tools/i.test(
        `${cause.message} ${cause.responseBody ?? ""}`,
      )
    ) {
      return { status: 400, message: NO_TOOLS_MESSAGE };
    }
    if (status === 401 || status === 403) {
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
    if (status === 400 && /context|too long|token/i.test(cause.message)) {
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
  }

  if (
    provider === "ollama" &&
    (isConnectionRefused(cause) || isConnectionRefused(error))
  ) {
    return {
      status: 502,
      message: "Couldn't reach Ollama. Make sure `ollama serve` is running.",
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
