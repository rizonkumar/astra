import type { FunctionReturnType } from "convex/server";

import type { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { RUN_NOTICES } from "../../../../convex/lib/notices";

type ThreadEvent = FunctionReturnType<typeof api.threadBoard.activity>[number];
type ScheduleEvent = FunctionReturnType<typeof api.schedules.failed>[number];
type WatchedThread = FunctionReturnType<
  typeof api.threadBoard.attention
>[number];

/** One thing that happened while the user was away. */
export interface ActivityItem {
  /** What "seen" is kept under: the thread's id, or the schedule's. */
  key: string;
  kind: "waiting" | "completed" | "failed" | "interrupted" | "budget";
  label: string;
  title: string;
  projectName: string;
  summary: string;
  /** What "seen" is compared with. */
  at: number;
  /** When it happened: what the list shows and sorts by. */
  happenedAt: number;
  scheduled: boolean;
  unread: boolean;
  projectId: Id<"projects">;
  /** Null for a schedule that didn't start: there is no thread. */
  threadId: Id<"conversations"> | null;
  messageId: Id<"messages"> | null;
}

export interface Seen {
  since: number;
  seen: Record<string, number>;
}

/** Apart from thread ids in the same list. */
export const scheduleKey = (id: string) => `schedule:${id}`;

const isNew = (key: string, at: number, { seen, since }: Seen) =>
  at > (seen[key] ?? since);

const labelOf = ({ status, approval }: ThreadEvent) => {
  switch (status) {
    case "waiting":
      return approval ? "Needs your approval" : "Needs your answer";
    case "completed":
      return "Finished";
    case "budget":
      return "Budget reached";
    case "interrupted":
      return "Interrupted";
    default:
      return "Failed";
  }
};

/** Threads and schedules in one list, newest first. */
export const toActivity = (
  threads: ThreadEvent[],
  schedules: ScheduleEvent[],
  seen: Seen,
): ActivityItem[] =>
  [
    ...threads.map((thread): ActivityItem => {
      const label = labelOf(thread);
      return {
        key: thread._id,
        kind: thread.status,
        label,
        title: thread.title,
        projectName: thread.projectName,
        // "Interrupted · Interrupted" says nothing twice.
        summary: thread.summary === label ? "" : thread.summary,
        at: thread.at,
        happenedAt: thread.happenedAt,
        scheduled: thread.scheduled,
        unread: !thread.settled && isNew(thread._id, thread.at, seen),
        projectId: thread.projectId,
        threadId: thread._id,
        messageId: thread.messageId,
      };
    }),
    ...schedules.map((schedule): ActivityItem => {
      const key = scheduleKey(schedule._id);
      return {
        key,
        kind: "failed",
        label: "Scheduled run failed",
        title: schedule.name,
        projectName: schedule.projectName,
        summary: schedule.error,
        at: schedule.at,
        happenedAt: schedule.at,
        scheduled: false,
        unread: isNew(key, schedule.at, seen),
        projectId: schedule.projectId,
        threadId: null,
        messageId: null,
      };
    }),
  ].sort((a, b) => b.happenedAt - a.happenedAt);

/** How many are unread, from what is always loaded (see `toActivity`). */
export const countUnread = (
  threads: WatchedThread[],
  schedules: ScheduleEvent[],
  seen: Seen,
) =>
  threads.filter(
    ({ _id, status, at, settled }) =>
      status in RUN_NOTICES && !settled && isNew(_id, at, seen),
  ).length +
  schedules.filter(({ _id, at }) => isNew(scheduleKey(_id), at, seen)).length;
