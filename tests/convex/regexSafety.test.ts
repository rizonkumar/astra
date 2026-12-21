import { describe, expect, it } from "vitest";

import { api } from "../../convex/_generated/api";
import { hasNestedRepetition } from "../../convex/lib/regex";
import { seedProject } from "./seed";
import { setup } from "./setup";

describe("hasNestedRepetition", () => {
  it.each([
    "(a+)+$",
    "(a*)*",
    "(\\w+\\s?)*x",
    "((ab)+c)+",
    "(a{2,})+",
    "(a|b+)*",
    "(a|a)+$",
    "(a|aa)+$",
    "([a-z]|[a-z0-9])+$",
    "(?:a|ab)*c",
    "((a|b|a))+",
    "(a|)+",
    ".*.*.*.*.*x",
    ".*?.*?.*?x",
    "\\w+\\d*\\w+x",
    "(a+)\\1+",
    "(a+)+\\1",
    "(?<n>a+)\\k<n>+",
    "(a|b)+\\1",
  ])("flags %s", (pattern) => {
    expect(hasNestedRepetition(pattern)).toBe(true);
  });

  it.each([
    "foo.*bar",
    "(foo|bar)+",
    "(ab)+",
    "\\d{3}-\\d{4}",
    "(a{2})+",
    "[(+*]+",
    "\\(a+\\)+",
    "(a+)?b",
    "(a+)b*",
    "a+b+c+",
    ".*foo.*",
    "(foo|bar)?baz",
    "(foo|bar){1,3}",
    "(\\d{3})-\\1",
    "(a+)\\1",
    "(?=a+)b",
    "^\\s*import\\s+.*from",
  ])("allows %s", (pattern) => {
    expect(hasNestedRepetition(pattern)).toBe(false);
  });
});

describe("searchContent regex guard", () => {
  const options = { matchCase: false, wholeWord: false, regex: true };

  it("refuses a pattern that repeats a repetition", async () => {
    const env = setup();
    const projectId = await seedProject(env, { "a.txt": `${"a".repeat(40)}!` });
    const result = await env.asOwner.query(api.search.searchContent, {
      projectId,
      query: "(a+)+$",
      options,
    });
    expect(result).toMatchObject({ ok: false });
  });

  it("still runs ordinary patterns", async () => {
    const env = setup();
    const projectId = await seedProject(env, { "a.txt": "foo bar" });
    const result = await env.asOwner.query(api.search.searchContent, {
      projectId,
      query: "fo+",
      options,
    });
    expect(result).toMatchObject({ ok: true, totalMatches: 1 });
  });
});
