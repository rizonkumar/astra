import { describe, expect, it } from "vitest";

import { getSharedRuntime, retainSharedRuntime } from "./shared-runtime";

describe("shared runtimes", () => {
  it("shares one runtime per project", () => {
    expect(getSharedRuntime("p1")).toBe(getSharedRuntime("p1"));
    expect(getSharedRuntime("p1")).not.toBe(getSharedRuntime("p2"));
  });

  it("drops idle, unheld runtimes of other projects when one is retained", () => {
    const stale = getSharedRuntime("stale");
    const release = retainSharedRuntime("current");
    expect(getSharedRuntime("stale")).not.toBe(stale);
    release();
  });

  it("keeps the retained project's runtime", () => {
    const runtime = getSharedRuntime("keep");
    const release = retainSharedRuntime("keep");
    expect(getSharedRuntime("keep")).toBe(runtime);
    release();
  });
});
