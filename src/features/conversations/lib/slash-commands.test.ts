import { describe, expect, it } from "vitest";

import {
  BUILTIN_SKILLS,
  expandSkill,
  filterCommands,
  findSlash,
  mergeCommands,
  parseCommandFile,
  parseInvocation,
  type SlashCommand,
} from "./slash-commands";

describe("findSlash", () => {
  it("finds / at the start or after whitespace", () => {
    expect(findSlash("/", 1)).toEqual({ start: 0, query: "" });
    expect(findSlash("hi /fi", 6)).toEqual({ start: 3, query: "fi" });
    expect(findSlash("line\n/te", 8)).toEqual({ start: 5, query: "te" });
  });

  it("ignores slashes inside words and paths", () => {
    expect(findSlash("src/app", 7)).toBeNull();
    expect(findSlash("a/", 2)).toBeNull();
    expect(findSlash("/fix it", 7)).toBeNull();
  });
});

describe("filterCommands", () => {
  const all = mergeCommands(BUILTIN_SKILLS);

  it("lists every command for an empty query", () => {
    expect(filterCommands(all, "")).toBe(all);
  });

  it("puts prefix matches first and keeps groups in order", () => {
    const names = filterCommands(all, "a").map((c) => c.name);
    expect(names.slice(0, 2)).toEqual(["agent", "ask"]);
    expect(filterCommands(all, "rev")[0].name).toBe("review");
  });

  it("matches fuzzily and by description", () => {
    expect(filterCommands(all, "mdl").map((c) => c.name)).toContain("model");
    expect(filterCommands(all, "thread").map((c) => c.name)).toContain("new");
    expect(filterCommands(all, "zzz")).toEqual([]);
    // Two letters don't match inside descriptions ("code" for "de").
    expect(filterCommands(all, "de").map((c) => c.name)).not.toContain("plan");
  });
});

describe("mergeCommands", () => {
  it("lets yours beat project beat built-in, and never shadows modes", () => {
    const skill = (
      name: string,
      source: "user" | "project" | "builtin",
    ): SlashCommand => ({
      kind: "skill",
      name,
      description: source,
      prompt: source,
      source,
    });
    const merged = mergeCommands([
      skill("fix", "builtin"),
      skill("fix", "project"),
      skill("fix", "user"),
      skill("ask", "user"),
    ]);
    const fixes = merged.filter((c) => c.name === "fix");
    expect(fixes).toHaveLength(1);
    expect(fixes[0]).toMatchObject({ source: "user" });
    expect(merged.filter((c) => c.name === "ask")).toEqual([
      expect.objectContaining({ kind: "mode" }),
    ]);
  });
});

describe("parseCommandFile", () => {
  it("reads the description from frontmatter", () => {
    expect(
      parseCommandFile(
        "Deploy App.md",
        '---\ndescription: "Ship to prod"\nmodel: x\n---\nDeploy $ARGUMENTS now\n',
      ),
    ).toEqual({
      name: "deploy-app",
      description: "Ship to prod",
      prompt: "Deploy $ARGUMENTS now",
    });
  });

  it("falls back to the first line, without a heading mark", () => {
    expect(
      parseCommandFile("tidy.md", "\n# Tidy up\r\n\r\nRemove dead code."),
    ).toEqual({
      name: "tidy",
      description: "Tidy up",
      prompt: "# Tidy up\n\nRemove dead code.",
    });
  });
});

describe("skills", () => {
  it("replaces $ARGUMENTS or appends extra text", () => {
    expect(expandSkill("Fix $ARGUMENTS please", "the header")).toBe(
      "Fix the header please",
    );
    expect(expandSkill("Explain it.", "")).toBe("Explain it.");
    expect(expandSkill("Explain it.", "briefly")).toBe(
      "Explain it.\n\nbriefly",
    );
  });

  it("parses a typed invocation of a known skill", () => {
    const names = new Set(["fix"]);
    expect(parseInvocation("/fix the nav bar", names)).toEqual({
      name: "fix",
      args: "the nav bar",
    });
    expect(parseInvocation("/fix", names)).toEqual({ name: "fix", args: "" });
    expect(parseInvocation("/nope x", names)).toBeNull();
    expect(parseInvocation("please /fix", names)).toBeNull();
  });
});
