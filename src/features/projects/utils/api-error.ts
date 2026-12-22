import { isHTTPError } from "ky";

import { NoModelError } from "@/features/onboarding/store/use-connect-model";

/** Pulls the `{ error }` message our route handlers return, with a fallback. */
export const getApiErrorMessage = (error: unknown, fallback: string) => {
  if (
    isHTTPError(error) &&
    typeof error.data === "object" &&
    error.data !== null &&
    "error" in error.data &&
    typeof error.data.error === "string"
  ) {
    return error.data.error;
  }
  if (error instanceof NoModelError) return error.message;
  return fallback;
};
