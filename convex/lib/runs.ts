/**
 * Liveness limits for agent runs, shared by the Convex recovery job and the
 * Inngest agent loop.
 */

/** A running reply with no write or heartbeat for this long is interrupted. */
export const STALE_RUN_MS = 5 * 60_000;

/** The agent loop pings its reply this often while it waits on the model. */
export const RUN_HEARTBEAT_MS = 30_000;

/** How long an askUser call waits for the user before it carries on. */
export const ASK_USER_TIMEOUT_MS = 30 * 60_000;

/** Longest summary kept of a thread's older messages. */
export const MAX_THREAD_SUMMARY_CHARS = 6_000;

/** Unsummarised messages read for a run or /compact, newest first. */
export const MAX_THREAD_HISTORY = 80;

/** Shown on a reply whose run stopped responding. */
export const INTERRUPTED_MESSAGE =
  "The run stopped responding. The server may have restarted mid-run.";
