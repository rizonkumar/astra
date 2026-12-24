import type { Message } from "../types";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** "4s", "1m 05s", "1h 02m": elapsed time for run timers. */
export const formatDuration = (ms: number) => {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    return `${minutes}m ${String(seconds % 60).padStart(2, "0")}s`;
  }
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
};

/** How long something took, or null when unknown or it would read "0s". */
export const shownDuration = (
  startedAt: number,
  endedAt: number | undefined,
) => {
  if (endedAt === undefined) return null;
  const took = endedAt - startedAt;
  return took >= 1000 ? took : null;
};

/** "2:14 PM" today, "Mar 4, 2:14 PM" otherwise. */
export const formatClock = (timestamp: number, now = Date.now()) => {
  const date = new Date(timestamp);
  const time = date.toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
  return new Date(now).toDateString() === date.toDateString()
    ? time
    : `${date.toLocaleDateString(undefined, { month: "short", day: "numeric" })}, ${time}`;
};

/**
 * Footer timestamps: "2:14 PM" today, "Friday 2:14 PM" this week, then
 * "Mar 4, 2:14 PM".
 */
export const formatStamp = (timestamp: number, now = Date.now()) => {
  const date = new Date(timestamp);
  const time = date.toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
  if (new Date(now).toDateString() === date.toDateString()) return time;
  if (now - timestamp < 6 * DAY) {
    return `${date.toLocaleDateString(undefined, { weekday: "long" })} ${time}`;
  }
  return `${date.toLocaleDateString(undefined, { month: "short", day: "numeric" })}, ${time}`;
};

/** "just now", "5m ago", "3h ago", "7d ago", then a date. */
export const formatAgo = (timestamp: number, now: number) => {
  const elapsed = Math.max(0, now - timestamp);
  if (elapsed < MINUTE) return "just now";
  if (elapsed < HOUR) return `${Math.floor(elapsed / MINUTE)}m ago`;
  if (elapsed < DAY) return `${Math.floor(elapsed / HOUR)}h ago`;
  if (elapsed < 30 * DAY) return `${Math.floor(elapsed / DAY)}d ago`;
  return new Date(timestamp).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
};

/**
 * When a reply's run started and settled. Replies from before runs were
 * timed fall back to the message's creation time and have no end.
 */
export const turnTiming = (message: Message) => ({
  startedAt: message.startedAt ?? message.sentAt ?? message._creationTime,
  completedAt: message.completedAt,
});
