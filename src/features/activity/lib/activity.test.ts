import { describe, expect, it } from "vitest";

import { countUnread, scheduleKey, toActivity } from "./activity";

type Threads = Parameters<typeof toActivity>[0];
type Schedules = Parameters<typeof toActivity>[1];

const thread = (id: string, at: number, fields: object = {}) =>
  ({
    _id: id,
    projectId: "p",
    projectName: "Shop",
    title: id,
    status: "completed",
    approval: false,
    summary: "Added it",
    scheduled: false,
    messageId: `reply ${id}`,
    at,
    happenedAt: at,
    settled: false,
    ...fields,
  }) as unknown as Threads[number];

const schedule = (id: string, at: number) =>
  ({
    _id: id,
    projectId: "p",
    projectName: "Shop",
    name: "Nightly",
    error: "No key",
    at,
  }) as unknown as Schedules[number];

describe("activity", () => {
  it("puts threads and schedules in one list, newest first", () => {
    const items = toActivity(
      [thread("a", 30), thread("b", 10)],
      [schedule("s", 20)],
      { since: 0, seen: {} },
    );
    expect(items.map((item) => item.key)).toEqual(["a", scheduleKey("s"), "b"]);
    expect(items[1]).toMatchObject({ threadId: null, summary: "No key" });
  });

  it("shows a run at the time it ended, not when its thread last changed", () => {
    const items = toActivity(
      [thread("old", 30, { happenedAt: 5 }), thread("new", 10)],
      [],
      { since: 20, seen: {} },
    );
    expect(items.map(({ key, unread }) => [key, unread])).toEqual([
      ["new", false],
      ["old", true],
    ]);
  });

  it("says what is needed, once", () => {
    const seen = { since: 0, seen: {} };
    const [waiting, approval, stopped] = toActivity(
      [
        thread("a", 3, { status: "waiting" }),
        thread("b", 2, { status: "waiting", approval: true }),
        thread("c", 1, { status: "interrupted", summary: "Interrupted" }),
      ],
      [],
      seen,
    );
    expect(waiting.label).toBe("Needs your answer");
    expect(approval.label).toBe("Needs your approval");
    expect(stopped).toMatchObject({ label: "Interrupted", summary: "" });
  });

  it("counts what the list shows as unread", () => {
    const threads = [
      thread("new", 30),
      thread("seen", 30),
      thread("again", 40),
      thread("before", 5),
      thread("settled", 30, { settled: true }),
    ];
    const schedules = [schedule("s", 30), schedule("old", 5)];
    const seen = { since: 10, seen: { seen: 30, again: 30 } };
    const unread = toActivity(threads, schedules, seen).filter((i) => i.unread);
    expect(unread.map((item) => item.key)).toEqual([
      "again",
      "new",
      scheduleKey("s"),
    ]);
    const watched = threads as unknown as Parameters<typeof countUnread>[0];
    expect(countUnread(watched, schedules, seen)).toBe(3);
  });

  it("doesn't count what still runs or was stopped", () => {
    const watched = ["processing", "cancelled"].map((status) => ({
      ...thread("t", 30),
      status,
    })) as unknown as Parameters<typeof countUnread>[0];
    expect(countUnread(watched, [], { since: 0, seen: {} })).toBe(0);
  });
});
