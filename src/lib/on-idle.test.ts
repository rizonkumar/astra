import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { onIdle } from "./on-idle";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("onIdle", () => {
  it("asks the browser for an idle moment and can take it back", () => {
    const requestIdleCallback = vi.fn(() => 7);
    const cancelIdleCallback = vi.fn();
    vi.stubGlobal("window", { requestIdleCallback, cancelIdleCallback });
    const work = vi.fn();
    const cancel = onIdle(work);
    // A page that is never idle still gets there.
    expect(requestIdleCallback).toHaveBeenCalledWith(work, { timeout: 3_000 });
    cancel();
    expect(cancelIdleCallback).toHaveBeenCalledWith(7);
  });

  it("waits a moment where there is no idle callback", () => {
    vi.stubGlobal("window", {});
    const work = vi.fn();
    onIdle(work);
    const cancelled = vi.fn();
    onIdle(cancelled)();
    expect(work).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(work).toHaveBeenCalledTimes(1);
    expect(cancelled).not.toHaveBeenCalled();
  });
});
