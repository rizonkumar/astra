import { describe, expect, it } from "vitest";

import { parseGitignore } from "@/features/projects/lib/local-folder/gitignore";

describe("parseGitignore", () => {
  it("ignores nothing for an empty or comment-only file", () => {
    expect(parseGitignore("")("a.ts", false)).toBe(false);
    expect(parseGitignore("# just a comment\n\n")("a.ts", false)).toBe(false);
  });

  it("matches a bare name at any depth", () => {
    const ignored = parseGitignore("debug.log");
    expect(ignored("debug.log", false)).toBe(true);
    expect(ignored("logs/debug.log", false)).toBe(true);
    expect(ignored("debug.log.bak", false)).toBe(false);
  });

  it("supports * and ? without crossing folders", () => {
    const ignored = parseGitignore("*.log\nfile?.txt");
    expect(ignored("a.log", false)).toBe(true);
    expect(ignored("deep/b.log", false)).toBe(true);
    expect(ignored("file1.txt", false)).toBe(true);
    expect(ignored("file10.txt", false)).toBe(false);
    expect(ignored("a.logs", false)).toBe(false);
  });

  it("anchors patterns that start with or contain a slash", () => {
    const ignored = parseGitignore("/build\nsrc/generated");
    expect(ignored("build", true)).toBe(true);
    expect(ignored("app/build", true)).toBe(false);
    expect(ignored("src/generated", true)).toBe(true);
    expect(ignored("lib/src/generated", true)).toBe(false);
  });

  it("applies directory-only patterns to folders only", () => {
    const ignored = parseGitignore("tmp/");
    expect(ignored("tmp", true)).toBe(true);
    expect(ignored("a/tmp", true)).toBe(true);
    expect(ignored("tmp", false)).toBe(false);
  });

  it("handles ** in the middle and at the end", () => {
    const ignored = parseGitignore("docs/**/*.md\nout/**");
    expect(ignored("docs/a.md", false)).toBe(true);
    expect(ignored("docs/x/y/a.md", false)).toBe(true);
    expect(ignored("other/docs/a.md", false)).toBe(false);
    expect(ignored("out/a/b.js", false)).toBe(true);
  });

  it("lets a later ! rule un-ignore, in order", () => {
    const ignored = parseGitignore("*.env\n!example.env");
    expect(ignored("prod.env", false)).toBe(true);
    expect(ignored("example.env", false)).toBe(false);
    const reversed = parseGitignore("!example.env\n*.env");
    expect(reversed("example.env", false)).toBe(true);
  });

  it("escapes regex characters and a leading backslash", () => {
    const ignored = parseGitignore("a+b(1).txt\n\\#notes");
    expect(ignored("a+b(1).txt", false)).toBe(true);
    expect(ignored("aab(1).txt", false)).toBe(false);
    expect(ignored("#notes", false)).toBe(true);
  });

  it("accepts CRLF line endings and trailing spaces", () => {
    const ignored = parseGitignore("a.txt  \r\nb.txt\r\n");
    expect(ignored("a.txt", false)).toBe(true);
    expect(ignored("b.txt", false)).toBe(true);
  });
});
