import ky, { isTimeoutError } from "ky";
import { toast } from "sonner";
import type { z } from "zod";

import { settingsAction } from "@/features/settings/lib/toast-error";
import { getApiErrorMessage } from "@/features/projects/utils/api-error";

interface AiRequestOptions {
  signal: AbortSignal;
  timeout: number;
}

/** POSTs JSON to one of our AI routes and validates the response shape. */
export const postAi = <T>(
  url: string,
  body: unknown,
  schema: z.ZodType<T>,
  { signal, timeout }: AiRequestOptions,
): Promise<T> =>
  ky.post(url, { json: body, signal, timeout, retry: 0 }).json(schema);

export const isAbort = (error: unknown) =>
  error instanceof DOMException && error.name === "AbortError";

/**
 * Shows a toast for a failed AI request. Errors that point at model setup
 * (missing key, unknown model) get a shortcut into Settings.
 */
export const reportAiError = (error: unknown, fallback: string) => {
  if (isAbort(error)) return;
  const message = isTimeoutError(error)
    ? "The model took too long to respond."
    : getApiErrorMessage(error, fallback);

  toast.error(message, {
    id: "ai-request-error",
    action: settingsAction(message),
  });
};
