import { describe, expect, it } from "vitest";

import { currentLogState, failureOf, isFixable } from "./failure";

describe("failureOf", () => {
  it("tells what stopped a deploy from the host's answer", () => {
    expect(failureOf(401, "")).toBe("auth");
    expect(failureOf(403, "")).toBe("auth");
    expect(failureOf(402, "")).toBe("limit");
    expect(failureOf(429, "")).toBe("limit");
    expect(failureOf(0, "")).toBe("unreachable");
    expect(failureOf(503, "")).toBe("unreachable");
    expect(failureOf(400, "Vercel: Invalid vercel.json")).toBe("config");
    expect(failureOf(400, "Vercel: Name is taken")).toBe("rejected");
  });
});

describe("isFixable", () => {
  it("offers the agent only what code can fix", () => {
    const on = (
      failure?: Parameters<typeof isFixable>[0]["failure"],
      providerDeployId?: string,
    ) => isFixable({ status: "error", failure, providerDeployId });
    expect(on("build", "d")).toBe(true);
    expect(on("config")).toBe(true);
    expect(on("auth", "d")).toBe(false);
    expect(on("timeout", "d")).toBe(false);
    // From before the reason was kept.
    expect(on(undefined, "d")).toBe(true);
    expect(on(undefined)).toBe(false);
    expect(
      isFixable({
        status: "ready",
        failure: "build",
        providerDeployId: "d",
      }),
    ).toBe(false);
  });
});

describe("currentLogState", () => {
  it("gives up on a log that never came", () => {
    const row = { logState: "loading" as const, updatedAt: 0 };
    expect(currentLogState(row, 60_000)).toBe("loading");
    expect(currentLogState(row, 200_000)).toBe("failed");
    expect(currentLogState({ updatedAt: 0 }, 200_000)).toBeUndefined();
  });
});
