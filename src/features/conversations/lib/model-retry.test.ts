import { describe, expect, it } from "vitest";

import { retryWait } from "./model-retry";

const wait = (fields: Partial<Parameters<typeof retryWait>[0]>) =>
  retryWait({ failures: 1, failingForMs: 0, hasBackup: true, ...fields });

describe("retryWait", () => {
  it.each([true, false])("tries three times (backup: %s)", (hasBackup) => {
    expect([1, 2, 3].map((failures) => wait({ failures, hasBackup }))).toEqual([
      2_000,
      4_000,
      null,
    ]);
  });

  it("waits as long as the provider asks, within reason", () => {
    expect(wait({ askedMs: 500 })).toBe(500);
    expect(wait({ askedMs: 40_000, hasBackup: false })).toBe(40_000);
    expect(wait({ askedMs: 3_600_000, hasBackup: false })).toBe(2_000);
  });

  it("doesn't sit out a long wait when a backup is ready", () => {
    expect(wait({ askedMs: 40_000 })).toBeNull();
    expect(wait({ askedMs: 3_600_000 })).toBeNull();
    // Failures that each take long, e.g. a connection that times out.
    expect(wait({ failingForMs: 31_000 })).toBeNull();
    expect(wait({ failingForMs: 31_000, hasBackup: false })).toBe(2_000);
  });
});
