import { ConvexError } from "convex/values";

/** User-facing message from a Convex mutation error. */
export const getMutationErrorMessage = (error: unknown, fallback: string) =>
  error instanceof ConvexError && typeof error.data === "string"
    ? error.data
    : fallback;
