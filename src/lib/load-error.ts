import { ConvexError } from "convex/values";

/**
 * Plain words for a section that failed to load. A ConvexError carries a
 * message written for people, so it is shown as is; anything else (a server
 * stack, "[CONVEX Q(...)] Server Error") is not, and gets a generic line.
 */
export const describeLoadError = (
  error: unknown,
  online = typeof navigator === "undefined" ? true : navigator.onLine,
): string => {
  if (!online) return "You're offline. Retry once you're back online.";
  if (error instanceof ConvexError && typeof error.data === "string") {
    return error.data;
  }
  if (
    error instanceof ConvexError &&
    typeof error.data === "object" &&
    error.data !== null &&
    "message" in error.data &&
    typeof error.data.message === "string"
  ) {
    return error.data.message;
  }
  return "The server didn't answer as expected. Retry, or reload the page if it keeps happening.";
};
