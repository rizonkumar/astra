import { settingsPlace } from "@/features/settings/lib/settings-place";

/** What gets a schedule going again after an error. */
export type ScheduleFix =
  "settings" | "github" | "sourceControl" | "thread" | "run";

/** Reads it from the stored error (see `schedules/server/functions.ts`). */
export const scheduleFix = (error: string): ScheduleFix => {
  if (settingsPlace(error)) return "settings";
  if (!error.startsWith("Couldn't open the pull request")) return "run";
  if (/connect (?:your )?github|rejected your sign-in/i.test(error)) {
    return "github";
  }
  if (/in Source control|Push main first/.test(error)) return "sourceControl";
  // The work is done and waits on the thread's branch.
  return "thread";
};
