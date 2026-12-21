import { describe, expect, it } from "vitest";

import { needsGithubAccount } from "./client";

describe("needsGithubAccount", () => {
  it("matches an Error or a plain message", () => {
    expect(needsGithubAccount(new Error("Connect GitHub to continue"))).toBe(
      true,
    );
    expect(needsGithubAccount("Connect your GitHub account")).toBe(true);
  });
  it("ignores the connect-a-repository message and other errors", () => {
    expect(
      needsGithubAccount(new Error("Connect a GitHub repository first.")),
    ).toBe(false);
    expect(needsGithubAccount("Something else")).toBe(false);
    expect(needsGithubAccount(undefined)).toBe(false);
  });
});
