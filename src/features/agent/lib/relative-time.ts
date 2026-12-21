const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const MONTH = 30 * DAY;
const YEAR = 365 * DAY;

/** Compact relative time for dense lists: "now", "5m", "24h", "7d", "1mo", "2y". */
export const shortRelativeTime = (timestamp: number, now: number) => {
  const elapsed = Math.max(0, now - timestamp);
  if (elapsed < MINUTE) return "now";
  if (elapsed < HOUR) return `${Math.floor(elapsed / MINUTE)}m`;
  if (elapsed < DAY) return `${Math.floor(elapsed / HOUR)}h`;
  if (elapsed < MONTH) return `${Math.floor(elapsed / DAY)}d`;
  if (elapsed < YEAR) return `${Math.floor(elapsed / MONTH)}mo`;
  return `${Math.floor(elapsed / YEAR)}y`;
};

/** "Recent" (today), "Yesterday" or "Earlier", by the local calendar day. */
export const timeBucket = (timestamp: number, now: number) => {
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const start = today.getTime();
  // One calendar day back, not 24 hours: a day with a DST change is 23 or 25.
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  if (timestamp >= start) return "recent" as const;
  if (timestamp >= yesterday.getTime()) return "yesterday" as const;
  return "earlier" as const;
};
