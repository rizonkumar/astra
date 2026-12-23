import { describe, expect, it } from "vitest";

import { describeNotifications } from "@/features/notifications/lib/describe";

import { installState, isAppleMobile } from "./install-state";

const base = { standalone: false, canPrompt: false, touch: false };
const chrome = "Mozilla/5.0 (Macintosh) Chrome/140.0 Safari/537.36";
const safari = "Mozilla/5.0 (Macintosh) Version/19.0 Safari/605.1.15";

describe("installState", () => {
  it("picks how to install here", () => {
    const state = (over: Partial<Parameters<typeof installState>[0]>) =>
      installState({ ...base, userAgent: chrome, ...over });
    expect(state({ standalone: true, canPrompt: true })).toBe("installed");
    expect(state({ canPrompt: true })).toBe("prompt");
    expect(state({})).toBe("manual");
    expect(state({ userAgent: safari })).toBe("safari");
    // An iPad calls itself a Mac.
    expect(state({ userAgent: safari, touch: true })).toBe("ios");
    expect(state({ userAgent: "Mozilla/5.0 (iPhone) Safari" })).toBe("ios");
  });
});

describe("describeNotifications", () => {
  const describe_ = (
    over: Partial<Parameters<typeof describeNotifications>[0]>,
  ) =>
    describeNotifications({
      permission: "granted",
      homeScreen: false,
      enabled: true,
      push: "on",
      serverPush: true,
      ...over,
    });

  it("says when push can't reach a closed Flint", () => {
    expect(describe_({})).toContain("even when Flint is closed");
    expect(describe_({ serverPush: false })).toContain("aren't set up");
    expect(describe_({ push: "failed" })).toContain("couldn't turn on");
    expect(
      describe_({ permission: "unsupported", homeScreen: true }),
    ).toContain("Home Screen");
  });
});

describe("isAppleMobile", () => {
  it("tells an iPad that calls itself a Mac by its touch screen", () => {
    expect(isAppleMobile(safari, true)).toBe(true);
    expect(isAppleMobile(safari, false)).toBe(false);
    expect(isAppleMobile("Mozilla/5.0 (iPhone)", false)).toBe(true);
    expect(isAppleMobile("Mozilla/5.0 (Linux; Android 15)", true)).toBe(false);
  });
});
