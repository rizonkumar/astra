/**
 * How Flint writes counts, sizes, times and costs, one way for the whole app.
 * Counts and sizes are written the English way, like the words around them;
 * dates and times follow the reader's own settings.
 */
import { formatDistanceStrict } from "date-fns";

const MINUTE = 60_000;
const KB = 1024;
const MB = 1024 * KB;
const GB = 1024 * MB;

/** "1,234" */
export const formatCount = (count: number) => count.toLocaleString("en");

/** "1 file", "1,234 files"; pass `many` for "matches" or "branches". */
export const plural = (count: number, one: string, many = `${one}s`) =>
  `${formatCount(count)} ${count === 1 ? one : many}`;

const inUnits = (bytes: number, unit: number) =>
  Number((bytes / unit).toFixed(1));

/** "830 B", "120 KB", "1.4 MB", "1.5 GB" */
export const formatBytes = (bytes: number) => {
  if (bytes < KB) return `${bytes} B`;
  // What would round up to 1024 KB is 1 MB.
  if (Math.round(bytes / KB) < KB) return `${Math.round(bytes / KB)} KB`;
  if (inUnits(bytes, MB) < KB) return `${inUnits(bytes, MB)} MB`;
  return `${inUnits(bytes, GB)} GB`;
};

/**
 * "just now", "5 minutes ago", "in 2 days". Lists where every row has a time
 * use `shortRelativeTime` ("5m") instead.
 */
export const formatAgo = (timestamp: number, now = Date.now()) =>
  Math.abs(now - timestamp) < MINUTE
    ? "just now"
    : formatDistanceStrict(timestamp, now, { addSuffix: true });

/** "Mar 4, 2026, 2:14 PM": the exact time, for tooltips and records. */
export const formatDateTime = (timestamp: number) =>
  new Date(timestamp).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });

const compact = new Intl.NumberFormat("en", {
  notation: "compact",
  maximumSignificantDigits: 3,
});

/** "950", "12.4K", "128K", "1.05M" */
export const formatTokens = (tokens: number) =>
  compact.format(Math.round(tokens));

/** "$1.24", "$0.031", "<$0.001", "$0" */
export const formatCost = (usd: number) => {
  if (usd === 0) return "$0";
  if (usd < 0.001) return "<$0.001";
  if (usd < 1) return `$${usd.toFixed(3)}`;
  return `$${usd.toLocaleString("en", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
};
