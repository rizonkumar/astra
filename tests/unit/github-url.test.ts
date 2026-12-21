import { describe, expect, it } from "vitest";

import { parseGithubUrl } from "@/features/projects/lib/github-url";

describe("parseGithubUrl edge cases", () => {
  it.each([
    "https://github.com/a/b/tree/%ZZ",
    "https://github.com/a/b/tree/%",
    "https://github.com/./b",
    "https://github.com/a/..",
    "https://github.com/a/b/tree/../x",
    "https://github.com/a/b/tree/-flag",
    "https://github.com/a/b/tree/x%00y",
  ])("rejects %s", (url) => {
    expect(parseGithubUrl(url)).toBeNull();
  });

  it("accepts an uppercase host and a plain http scheme", () => {
    expect(parseGithubUrl("HTTP://GITHUB.COM/a/b")).toEqual({
      owner: "a",
      repo: "b",
    });
  });
});
