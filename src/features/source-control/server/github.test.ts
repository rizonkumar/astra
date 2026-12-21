import { describe, expect, it } from "vitest";

import { safeErrorMessage } from "./github";

describe("safeErrorMessage", () => {
  it("clips and redacts unexpected errors", () => {
    const message = safeErrorMessage(
      new Error(
        `request to https://x:ghp_${"a".repeat(30)}@api failed ${"y".repeat(500)}`,
      ),
    );
    expect(message.length).toBeLessThanOrEqual(300);
    expect(message).not.toContain("ghp_");
  });
  it("accepts non-errors", () => {
    expect(safeErrorMessage("plain")).toBe("plain");
  });
});
