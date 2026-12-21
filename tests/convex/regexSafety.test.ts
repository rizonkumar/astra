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
