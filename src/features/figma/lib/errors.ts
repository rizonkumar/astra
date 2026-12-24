import { plural } from "@/lib/format";
/** What can go wrong with Figma, in words for the user. */

export type FigmaErrorCode =
  | "no_token"
  | "bad_token"
  | "no_scope"
  | "no_access"
  | "not_found"
  | "rate_limited"
  | "too_large"
  | "unavailable";

/** Problems that a new token in Settings fixes. */
export const NEEDS_TOKEN: ReadonlySet<string> = new Set<FigmaErrorCode>([
  "no_token",
  "bad_token",
  "no_scope",
]);

export const NO_TOKEN_MESSAGE =
  "Add your Figma token in Settings, so Flint can read this frame.";

/** "45 seconds", "12 minutes", "about 3 hours", "about 4 days". */
export const formatWait = (seconds: number) => {
  if (seconds < 60) return plural(Math.max(1, Math.ceil(seconds)), "second");
  const minutes = Math.ceil(seconds / 60);
  if (minutes < 60) return plural(minutes, "minute");
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `about ${plural(hours, "hour")}`;
  return `about ${plural(Math.round(hours / 24), "day")}`;
};
