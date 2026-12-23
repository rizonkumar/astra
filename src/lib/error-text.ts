import { ConvexError } from "convex/values";

/** How browsers word a request that never got an answer. */
const OFFLINE = /failed to fetch|networkerror|load failed|network request/i;

/**
 * What to tell the user about a failure. Messages written for them (from
 * Flint's routes and Convex functions) stay; a browser's or Convex's own
 * wording becomes a plain sentence.
 */
export const errorText = (
  error: unknown,
  fallback = "Something went wrong. Please try again.",
) => {
  if (error instanceof ConvexError) {
    return typeof error.data === "string" ? error.data : fallback;
  }
  if (!(error instanceof Error) || !error.message) return fallback;
  if (error instanceof TypeError) {
    return OFFLINE.test(error.message)
      ? "Couldn't reach Flint. Check your connection and try again."
      : fallback;
  }
  // "[CONVEX M(files:rename)] [Request ID: …] Server Error"
  return error.message.startsWith("[CONVEX") ? fallback : error.message;
};
