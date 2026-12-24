import { describe, expect, it } from "vitest";

import type { StartedSync } from "../store/use-started-syncs";
import { runningTitle, SYNC_TIMEOUT_MS, syncOutcome } from "./sync-outcome";

const push: StartedSync = {
  id: "mine",
  projectId: "p" as never,
  operation: "push",
  owner: "acme",
  repo: "app",
  branch: "main",
  files: 3,
  headSha: "old",
  startedAt: 0,
};
const pull: StartedSync = { ...push, operation: "pull" };

type Status = Extract<
  NonNullable<Parameters<typeof syncOutcome>[1]>,
  { connected: true }
>;
const status = (fields: Partial<Status> = {}): Status => ({
  connected: true,
  owner: "acme",
  repo: "app",
  branch: "main",
  headSha: "old",
  lastSyncedAt: undefined,
  sync: undefined,
  note: undefined,
  lastResult: undefined,
  conflictCount: 0,
  revision: "",
  ...fields,
});

describe("syncOutcome", () => {
  it("links a finished push to its commit", () => {
    expect(runningTitle(push)).toBe("Pushing 3 files to main…");
    expect(
      syncOutcome(
        push,
        status({ lastResult: { id: "mine", headSha: "new" } }),
        1,
      ),
    ).toEqual({
      state: "done",
      title: "Pushed 3 files to main",
      url: "https://github.com/acme/app/commit/new",
    });
  });

  it("says why it failed", () => {
    expect(
      syncOutcome(
        push,
        status({ lastResult: { id: "mine", error: "Pull first." } }),
        1,
      ),
    ).toEqual({ state: "failed", title: "Push failed", error: "Pull first." });
  });

  it("waits through what others do", () => {
    const others = status({
      lastResult: { id: "theirs", headSha: "x" },
      sync: { operation: "push", state: "failed", error: "No", startedAt: 1 },
    });
    expect(syncOutcome(push, others, 1).state).toBe("running");
    expect(syncOutcome(push, undefined, SYNC_TIMEOUT_MS).state).toBe("running");
    expect(syncOutcome(push, others, SYNC_TIMEOUT_MS)).toMatchObject({
      state: "failed",
      title: "Push not confirmed",
    });
  });

  it("says when a pull brought nothing, and what it left out", () => {
    expect(
      syncOutcome(
        pull,
        status({ lastResult: { id: "mine", headSha: "old" } }),
        1,
      ),
    ).toMatchObject({ title: "Already up to date with main" });
    expect(
      syncOutcome(
        pull,
        status({
          lastResult: { id: "mine", headSha: "new" },
          note: "Skipped 1 file over 1 MB.",
        }),
        1,
      ),
    ).toMatchObject({
      title: "Pulled from main",
      note: "Skipped 1 file over 1 MB.",
    });
  });

  it("counts the files a pull left to merge", () => {
    const after = (conflictCount: number) =>
      syncOutcome(
        pull,
        status({ lastResult: { id: "mine", headSha: "new" }, conflictCount }),
        1,
      );
    expect(after(2)).toMatchObject({
      title: "Pulled from main. 2 files need merging",
      conflicts: 2,
    });
    expect(after(1)).toMatchObject({
      title: "Pulled from main. 1 file needs merging",
    });
    // They aren't what a push was about.
    expect(
      syncOutcome(
        push,
        status({ lastResult: { id: "mine" }, conflictCount: 2 }),
        1,
      ),
    ).toMatchObject({ title: "Pushed 3 files to main" });
  });

  it("makes up no number of files for a first push", () => {
    const first = { ...push, files: null };
    expect(runningTitle(first)).toBe("Pushing to main…");
    expect(
      syncOutcome(first, status({ lastResult: { id: "mine" } }), 1),
    ).toMatchObject({ title: "Pushed to main" });
  });

  it("says that the branch was switched, also at the same commit", () => {
    const change = { ...pull, switching: true };
    expect(runningTitle(change)).toBe("Switching to main…");
    expect(
      syncOutcome(
        change,
        status({ lastResult: { id: "mine", headSha: "old" } }),
        1,
      ),
    ).toMatchObject({ title: "Switched to main" });
  });

  it("waits to hear of a repository that was just linked", () => {
    const first = { ...push, linking: true };
    const before = { connected: false } as const;
    expect(syncOutcome(first, before, 1).state).toBe("running");
    expect(syncOutcome(first, before, SYNC_TIMEOUT_MS).state).toBe("gone");
  });

  it("is quiet once the project or its link is gone", () => {
    expect(syncOutcome(push, new Error("Not found"), 1).state).toBe("gone");
    expect(syncOutcome(push, { connected: false }, 1).state).toBe("gone");
  });
});
