import { describe, expect, it } from "vitest";

import { canFormat, changedSpan, formatText } from "./format";
import { parsePrettierConfig } from "./prettier-config";

describe("formatText", () => {
  it.each([
    ["a.tsx", "const a=<b  x='1'/>", 'const a = <b x="1" />;\n'],
    ["a.js", "let a = {b:1}", "let a = { b: 1 };\n"],
    ["a.json", '{"a":1}', '{ "a": 1 }\n'],
    ["a.css", "a{color:red}", "a {\n  color: red;\n}\n"],
    ["a.md", "* one\n* two", "- one\n- two\n"],
    ["a.yaml", "a:   1", "a: 1\n"],
    ["a.html", "<p>hi</p>", "<p>hi</p>\n"],
  ])("formats %s", async (path, before, after) => {
    expect((await formatText(path, before, 0, {}))?.formatted).toBe(after);
  });

  it("follows the options and the cursor", async () => {
    const result = await formatText("a.ts", 'const   a = "x"', 8, {
      semi: false,
      singleQuote: true,
    });
    expect(result).toMatchObject({
      formatted: "const a = 'x'\n",
      cursorOffset: 6,
    });
  });

  it("rejects broken code and leaves unknown and lock files alone", async () => {
    await expect(formatText("a.ts", "const = ", 0, {})).rejects.toThrow();
    expect(canFormat("main.go")).toBe(false);
    expect(canFormat("package-lock.json")).toBe(false);
    expect(await formatText("main.go", "x", 0, {})).toBeNull();
  });
});

describe("changedSpan", () => {
  it.each([
    ["abc", "abc", null],
    ["abc", "aXc", { from: 1, to: 2, insert: "X" }],
    ["aa", "aaa", { from: 2, to: 2, insert: "a" }],
    ["", "a", { from: 0, to: 0, insert: "a" }],
  ])("%j to %j", (before, after, expected) =>
    expect(changedSpan(before, after)).toEqual(expected),
  );
});

describe("parsePrettierConfig", () => {
  it("reads JSON, YAML and package.json, dropping what it can't use", () => {
    expect(
      parsePrettierConfig(
        ".prettierrc",
        '{"semi":false,"plugins":["x"],"printWidth":"wide"}',
      ),
    ).toEqual({ semi: false });
    expect(
      parsePrettierConfig(
        ".prettierrc",
        "semi: false # no\nprintWidth: 100\ntrailingComma: 'all'\noverrides:\n  - files: x\n",
      ),
    ).toEqual({ semi: false, printWidth: 100, trailingComma: "all" });
    expect(
      parsePrettierConfig("package.json", '{"prettier":{"useTabs":true}}'),
    ).toEqual({ useTabs: true });
    expect(parsePrettierConfig("package.json", '{"name":"x"}')).toBeNull();
    expect(parsePrettierConfig(".prettierrc", "{broken")).toBeNull();
  });
});
