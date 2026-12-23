import "server-only";

import { APICallError, DownloadError, RetryError } from "ai";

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

/** A connection that broke off or never answered, on top of the codes above. */
const DROPPED_CODES = new Set([
  "EPIPE",
  "EAI_AGAIN",
  "UND_ERR_SOCKET",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_BODY_TIMEOUT",
]);

const isDropped = (error: unknown, depth = 0): boolean => {
  if (typeof error !== "object" || error === null || depth > 4) return false;
  if ("code" in error && DROPPED_CODES.has(String(error.code))) return true;
  return "cause" in error && isDropped(error.cause, depth + 1);
};

type AiErrorDescription = { status: number; message: string };

interface ProviderFailure {
  status: number | undefined;
  text: string;
}

const isErrorStatus = (value: unknown): value is number =>
  typeof value === "number" && value >= 400 && value < 600;

/**
 * What the provider answered: a refused request, or an error it sent in the
 * middle of a stream (those carry a `statusCode`, or OpenRouter's numeric
 * `code`). Null for an error that isn't the provider's.
 */
const providerFailureOf = (cause: unknown): ProviderFailure | null => {
  if (APICallError.isInstance(cause)) {
    return {
      status: cause.statusCode,
      text: `${cause.message} ${cause.responseBody ?? ""}`,
    };
  }
  if (typeof cause !== "object" || cause === null) return null;
  // The AI SDK couldn't fetch an attachment; the provider had no part in it.
  if (DownloadError.isInstance(cause)) return null;
  const { statusCode, code, type, message } = cause as Record<string, unknown>;
  const status = [statusCode, code].find(isErrorStatus);
  if (status === undefined) return null;
  return {
    status,
    text: [message, type, code]
      .filter((value) => typeof value === "string")
      .join(" "),
  };
};

const isOutOfCredit = ({ status, text }: ProviderFailure) =>
  status === 402 ||
  /insufficient_quota|credit balance|out of credits/i.test(text) ||
  // A 429 also mentions billing when it is only a limit per minute.
  ((status === 400 || status === 403) && /billing/i.test(text));

/** A provider's failure as a status + message, or null when not recognized. */
const describeProviderFailure = (
  failure: ProviderFailure,
  label: string,
  modelPlace: string,
): AiErrorDescription | null => {
  const { status, text } = failure;
  // Ollama: "registry.ollama.ai/library/phi3:latest does not support tools".
  if (/does not support tools/i.test(text)) {
    return { status: 400, message: NO_TOOLS_MESSAGE };
  }
  if (isOutOfCredit(failure)) {
    return {
      status: 400,
      message: `Your ${label} account has no credit left, or billing isn't set up. Add credit there, or switch models in ${modelPlace}.`,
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
      message: `${label} rate limit or quota reached. Wait a moment or switch models in ${modelPlace}.`,
    };
  }
  if (status === 404) {
    return {
      status: 400,
      message: `${label} doesn't recognize this model. Pick another one in ${modelPlace}.`,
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

/** Where the chat, edit and suggestion models are picked. */
const MODEL_SETTINGS = "Settings → Models";

/**
 * Maps provider failures to a status + message safe to show the user, or
 * null when the error isn't a recognized provider/config failure.
 * `modelPlace` is where this model can be changed.
 */
export const describeAiError = (
  error: unknown,
  provider?: ProviderId,
  modelPlace = MODEL_SETTINGS,
): AiErrorDescription | null => {
  const cause = unwrap(error);
  const label = provider ? PROVIDER_CATALOG[provider].label : "The AI provider";

  if (cause instanceof AiConfigError) {
    return { status: cause.status, message: cause.message };
  }
  const failure = providerFailureOf(cause);
  if (failure) {
    const described = describeProviderFailure(failure, label, modelPlace);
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

/** Why a provider couldn't serve a request that another one could. */
export type OutageReason =
  "unavailable" | "overloaded" | "rate_limit" | "no_credit";

/**
 * The outage behind a failed model call, or null when another model isn't the
 * answer: a bad request, a refusal, or a key the user has to fix. Pass only
 * errors of the model call itself; a connection lost elsewhere (the database)
 * looks the same.
 */
export const outageReasonOf = (error: unknown): OutageReason | null => {
  const cause = unwrap(error);
  if (cause instanceof AiConfigError) return null;
  const failure = providerFailureOf(cause);
  if (failure?.status !== undefined) {
    const { status, text } = failure;
    if (/does not support tools/i.test(text)) return null;
    if (isOutOfCredit(failure)) return "no_credit";
    if (status === 429) return "rate_limit";
    if (status === 529 || (status >= 500 && /overloaded/i.test(text))) {
      return "overloaded";
    }
    return status >= 500 || status === 408 ? "unavailable" : null;
  }
  return [cause, error].some(
    (candidate) => isConnectionFailure(candidate) || isDropped(candidate),
  )
    ? "unavailable"
    : null;
};

/** Whether the same model call can work a moment later. */
export const isRetryableCall = (error: unknown) => {
  const cause = unwrap(error);
  return (
    outageReasonOf(error) !== null ||
    (APICallError.isInstance(cause) && cause.isRetryable)
  );
};

/** The wait a provider asked for with a refused call, in milliseconds. */
export const retryAfterMsOf = (error: unknown): number | undefined => {
  const cause = unwrap(error);
  if (!APICallError.isInstance(cause)) return undefined;
  const headers = cause.responseHeaders ?? {};
  const exact = Number.parseFloat(headers["retry-after-ms"] ?? "");
  const after = headers["retry-after"] ?? "";
  return [
    exact,
    // Either a number of seconds or a date.
    /^\s*[\d.]+\s*$/.test(after)
      ? Number.parseFloat(after) * 1000
      : Date.parse(after) - Date.now(),
  ].find((value) => Number.isFinite(value) && value >= 0);
};

/** User-facing message for any AI failure (used where an error must be stored, e.g. agent messages). */
export const toFriendlyAiMessage = (error: unknown, provider?: ProviderId) =>
  describeAiError(error, provider)?.message ??
  "The model request failed. Please try again.";

/** Converts recognized provider failures into an `HttpError`; leaves others untouched. */
export const toAiHttpError = (
  error: unknown,
  provider?: ProviderId,
  modelPlace?: string,
) => {
  const described = describeAiError(error, provider, modelPlace);
  return described ? new HttpError(described.status, described.message) : error;
};
