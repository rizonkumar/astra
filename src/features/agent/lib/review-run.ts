import type { Id } from "../../../../convex/_generated/dataModel";

/** One agent reply that changed files, as the review lists it. */
export type ReviewRun = {
  messageId: Id<"messages">;
  files: number;
  pending: number;
};
