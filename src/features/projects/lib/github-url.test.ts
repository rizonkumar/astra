import { describe, expect, it } from "vitest";

import { parseGithubUrl } from "./github-url";

describe("parseGithubUrl", () => {
  it("parses owner and repo", () => {
    expect(parseGithubUrl("https://github.com/acme/app")).toEqual({
      owner: "acme",
      repo: "app",
    });
    expect(parseGithubUrl("github.com/acme/app.git")).toEqual({
      owner: "acme",
      repo: "app",
    });
  });

  it("parses a branch, decoding it", () => {
    expect(
      parseGithubUrl("https://github.com/acme/app/tree/feat%2Fnew"),
    ).toEqual({ owner: "acme", repo: "app", branch: "feat/new" });
  });

  it("returns null instead of throwing on a malformed escape", () => {
    expect(parseGithubUrl("https://github.com/acme/app/tree/100%")).toBeNull();
  });

  it("rejects dot owners and repos", () => {
    expect(parseGithubUrl("https://github.com/../app")).toBeNull();
    expect(parseGithubUrl("https://github.com/acme/..")).toBeNull();
    expect(parseGithubUrl("https://github.com/./app")).toBeNull();
  });

  it("rejects unsafe branches", () => {
    expect(
      parseGithubUrl("https://github.com/acme/app/tree/a%2F..%2Fb"),
    ).toBeNull();
    expect(parseGithubUrl("https://github.com/acme/app/tree/-evil")).toBeNull();
    expect(parseGithubUrl("https://github.com/acme/app/tree/a%00b")).toBeNull();
  });

  it("rejects other hosts", () => {
    expect(parseGithubUrl("https://example.com/acme/app")).toBeNull();
  });
});
