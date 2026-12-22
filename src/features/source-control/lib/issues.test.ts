import { describe, expect, it } from "vitest";

import { issuePrompt, issueSearchWords } from "./issues";

describe("issueSearchWords", () => {
  it("keeps words and drops anything that could widen the search", () => {
    expect(issueSearchWords("login-button broken")).toBe("login-button broken");
    expect(issueSearchWords("repo:me/private -is:open")).toBe(
      "repo me private is open",
    );
    expect(issueSearchWords('a OR b" (x)')).toBe("a b x");
    expect(issueSearchWords("  :: ")).toBe("");
  });
});

describe("issuePrompt", () => {
  const issue = {
    number: 12,
    title: "Crash on save",
    url: "https://github.com/a/b/issues/12",
    labels: [],
    updatedAt: "2026-01-01T00:00:00Z",
    body: "Steps…",
  };

  it("carries the title, link and text", () => {
    expect(issuePrompt(issue)).toBe(
      "Work on GitHub issue #12: Crash on save\n\nhttps://github.com/a/b/issues/12\n\nThe issue says:\n\nSteps…",
    );
  });

  it("leaves the text out when there is none", () => {
    expect(issuePrompt({ ...issue, body: " " })).not.toContain("says");
  });
});
