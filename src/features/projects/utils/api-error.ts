import { isHTTPError } from "ky";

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
  return fallback;
};

export const getExportErrorMessage = (error: unknown) =>
  getApiErrorMessage(error, "Unable to export. Please try again.");
