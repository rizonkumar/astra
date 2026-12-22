import type { ScheduleTime } from "../../../../convex/lib/schedules";

export const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

/** 545 → "09:05", as a time field wants it. */
export const toTimeValue = (minute: number) =>
  `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;

/** "09:05" → 545; null while the field is empty. */
export const fromTimeValue = (value: string) => {
  const match = /^(\d{2}):(\d{2})/.exec(value);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
};

/** The time as the reader's language writes it, e.g. "9:05 AM". */
const clockTime = (minute: number) =>
  new Intl.DateTimeFormat(undefined, {
    timeStyle: "short",
    timeZone: "UTC",
  }).format(minute * 60_000);

/** "Mondays at 9:00 AM" */
export const describeSchedule = ({
  every,
  weekday,
  minute,
}: Omit<ScheduleTime, "timeZone">) => {
  const days = {
    day: "Every day",
    weekdays: "Weekdays",
    week: `${WEEKDAYS[weekday]}s`,
  }[every];
  return `${days} at ${clockTime(minute)}`;
};

/** Tasks to start from; the first is what most projects want. */
export const STARTERS = [
  {
    name: "Update dependencies",
    detail: "Newer packages every week, with the code they need changed",
    every: "week",
    prompt:
      "Update this project's dependencies. Look up the latest version of each package in package.json and update patch and minor versions. Update a major version only when you can also make the code changes it needs. Then run an install, the type check and the tests if you can, and fix what the updates broke. In your report, list each package with its old and new version, and the major updates you left out and why.",
  },
  {
    name: "Look for bugs",
    detail: "Read the code for mistakes and fix the clear ones",
    every: "week",
    prompt:
      "Read this project's code and look for real bugs: wrong logic, unhandled errors, missing cleanup, accessibility problems. Fix the ones you are sure about with small changes. Don't restyle or restructure code that works. In your report, list what you fixed and anything you noticed but weren't sure about.",
  },
  {
    name: "Keep the README current",
    detail: "Match the docs to what the code does now",
    every: "week",
    prompt:
      "Compare README.md with the code: setup steps, scripts, environment variable names and features. Correct what is out of date and add what is missing, in the style it is already written in. Change nothing else.",
  },
] as const;
