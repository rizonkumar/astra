import { describe, expect, it, vi } from "vitest";

vi.mock("@/features/source-control/server/github", () => ({}));
vi.mock("@/features/source-control/server/repo", () => ({}));
vi.mock("@/lib/convex-server", () => ({}));
vi.mock("@/lib/api/route", () => ({ HttpError: class extends Error {} }));

import { pullRequestBody } from "./pull-request";

const git = { owner: "me", repo: "app" };

describe("pullRequestBody", () => {
  it("closes the issue the thread was started from", () => {
    expect(
      pullRequestBody("flint/fix", git, {
        number: 12,
        url: "https://github.com/me/app/issues/12",
      }),
    ).toBe("Closes #12\n\nOpened from Flint thread branch `flint/fix`.");
  });

  it("doesn't close another repository's issue with the same number", () => {
    const body = pullRequestBody("flint/fix", git, {
      number: 12,
      url: "https://github.com/me/old/issues/12",
    });
    expect(body).not.toContain("Closes");
    expect(pullRequestBody("flint/fix", git, null)).toBe(body);
  });
});
