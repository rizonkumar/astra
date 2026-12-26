/** Size caps and shared copy for reviewing an agent run's changes (checkpoints and branches). */

import { cutText } from "./text";

/** Each side of a diff is capped so a huge file can't blow the query limits. */
export const MAX_DIFF_CHARS = 200_000;
/** Line counts are only computed for files small enough to diff cheaply. */
export const MAX_STATS_CHARS = 60_000;
/** Per-hunk review covers files up to this size (before, final and now together). */
export const MAX_REVIEW_CHARS = 400_000;

export const ALREADY_REVIEWED = "This change has already been reviewed.";

export const capped = (text: string | undefined) => {
  if (text === undefined) return { text: undefined, truncated: false };
  if (text.length > MAX_DIFF_CHARS) {
    return { text: cutText(text, 0, MAX_DIFF_CHARS), truncated: true };
  }
  return { text, truncated: false };
};
