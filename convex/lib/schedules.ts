/** When scheduled tasks run. Shared by Convex and the schedule dialog. */

export const MAX_SCHEDULES = 20;
export const MAX_SCHEDULE_NAME = 80;
export const MAX_SCHEDULE_PROMPT = 20_000;

/** "week" runs on one weekday, "weekdays" Monday to Friday. */
export type ScheduleEvery = "day" | "weekdays" | "week";

export interface ScheduleTime {
  every: ScheduleEvery;
  /** 0 is Sunday; only used by "week". */
  weekday: number;
  /** Minutes after midnight in `timeZone`. */
  minute: number;
  timeZone: string;
}

const DAY_MS = 24 * 60 * 60_000;

export const isTimeZone = (timeZone: string) => {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
};

/** The clock on the wall in `timeZone`, as if it were UTC. */
const wallClock = (time: number, timeZone: string) => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    })
      .formatToParts(time)
      .map(({ type, value }) => [type, Number(value)]),
  );
  return Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
};

/** The moment the wall clock in `timeZone` shows `wall`. */
const fromWallClock = (wall: number, timeZone: string) => {
  const guess = wall - (wallClock(wall, timeZone) - wall);
  // The offset may differ at the guess itself, around a clock change.
  return wall - (wallClock(guess, timeZone) - guess);
};

const runsOn = (day: number, { every, weekday }: ScheduleTime) =>
  every === "day" ||
  (every === "week" ? day === weekday : day >= 1 && day <= 5);

/** The first run after `after`. */
export const nextRunAfter = (time: ScheduleTime, after: number) => {
  const today = Math.floor(wallClock(after, time.timeZone) / DAY_MS) * DAY_MS;
  for (let ahead = 0; ahead <= 8; ahead++) {
    const day = today + ahead * DAY_MS;
    if (!runsOn(new Date(day).getUTCDay(), time)) continue;
    const at = fromWallClock(day + time.minute * 60_000, time.timeZone);
    if (at > after) return at;
  }
  throw new Error("No next run");
};
