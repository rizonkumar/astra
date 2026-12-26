import { describe, expect, it } from "vitest";

import { matchGlob, readEditorConfigs } from "./editorconfig";

const styleOf = (content: string, path: string) =>
  readEditorConfigs([{ path: ".editorconfig", content }])(path);

describe("matchGlob", () => {
  it.each([
    ["*", "a.ts", true],
    ["*", "src/a.ts", true],
    ["*.ts", "src/deep/a.ts", true],
    ["*.ts", "a.tsx", false],
    ["Makefile", "lib/Makefile", true],
    ["src/*.ts", "src/a.ts", true],
    ["src/*.ts", "src/deep/a.ts", false],
    ["src/**.ts", "src/deep/a.ts", true],
    ["src/**/a.ts", "src/a.ts", true],
    ["src/**/a.ts", "src/x/y/a.ts", true],
    ["/a.ts", "a.ts", true],
    ["/a.ts", "src/a.ts", false],
    ["?.ts", "a.ts", true],
    ["?.ts", "ab.ts", false],
    ["[ab].ts", "b.ts", true],
    ["[a-c].ts", "b.ts", true],
    ["[!ab].ts", "b.ts", false],
    ["[!ab].ts", "c.ts", true],
    ["[a-].ts", "-.ts", true],
    ["*.{js,ts}", "a.ts", true],
    ["*.{js,ts}", "a.css", false],
    ["*.{js,t{s,sx}}", "a.tsx", true],
    ["{package.json,*.yml}", "ci/a.yml", true],
    ["{single}.b", "{single}.b", true],
    ["{single}.b", "single.b", false],
    ["{open.b", "{open.b", true],
    ["a{,.min}.js", "a.min.js", true],
    ["a{,.min}.js", "a.js", true],
    ["v{1..12}.md", "v7.md", true],
    ["v{1..12}.md", "v13.md", false],
    ["{a{1..3},b}.md", "b.md", true],
    ["a\\*.ts", "a*.ts", true],
    ["a\\*.ts", "ab.ts", false],
    ["a(b)+.ts", "a(b)+.ts", true],
    ["my-app/*.ts", "my-app/a.ts", true],
    ["été.md", "été.md", true],
  ])("%s on %s: %s", (glob, path, matches) => {
    expect(matchGlob(glob)(path)).toBe(matches);
  });

  it("answers quickly for a name made of stars", () => {
    const start = Date.now();
    matchGlob(`${"*".repeat(500)}x`)("a".repeat(200));
    expect(Date.now() - start).toBeLessThan(200);
  });
});

describe("readEditorConfigs", () => {
  it("reads every property it knows", () => {
    expect(
      styleOf(
        [
          "; a comment",
          "root = true",
          "[*]",
          "indent_style = space",
          "Indent_Size = 4 # columns",
          "end_of_line = CRLF",
          "trim_trailing_whitespace = true",
          "insert_final_newline = false",
          "max_line_length = 100",
          "charset = utf-8",
        ].join("\r\n"),
        "a.ts",
      ),
    ).toEqual({
      useTabs: false,
      indentSize: 4,
      tabWidth: 4,
      endOfLine: "CRLF",
      trimTrailingWhitespace: true,
      insertFinalNewline: false,
      maxLineLength: 100,
    });
  });

  it("knows a tab's width apart from the indent's", () => {
    expect(styleOf("[*]\nindent_style=tab\ntab_width=8", "a")).toEqual({
      useTabs: true,
      indentSize: 8,
      tabWidth: 8,
    });
    expect(styleOf("[*]\nindent_style=tab\nindent_size=4", "a")).toEqual({
      useTabs: true,
      indentSize: 4,
      tabWidth: 4,
    });
    expect(
      styleOf("[*]\nindent_style=space\nindent_size=2\ntab_width=8", "a"),
    ).toEqual({ useTabs: false, indentSize: 2, tabWidth: 8 });
    expect(styleOf("[*]\nindent_size=tab\ntab_width=3", "a")).toEqual({
      useTabs: true,
      indentSize: 3,
      tabWidth: 3,
    });
    expect(styleOf("[*]\nindent_style=tab", "a")).toEqual({ useTabs: true });
  });

  it("lets later sections win, and unset take one back", () => {
    const config =
      "[*]\nindent_size=4\ntrim_trailing_whitespace=true\n[*.md]\ntrim_trailing_whitespace=unset\nindent_size=2";
    expect(styleOf(config, "docs/a.md")).toEqual({
      indentSize: 2,
      tabWidth: 2,
    });
    expect(styleOf(config, "a.ts").trimTrailingWhitespace).toBe(true);
  });

  it("puts nearer files first and stops at root = true", () => {
    const at = readEditorConfigs([
      { path: "pkg/ui/.editorconfig", content: "[*]\nindent_size=8" },
      { path: ".editorconfig", content: "[*]\nindent_size=2\nend_of_line=lf" },
      { path: "pkg/.editorconfig", content: "root=true\n[/ui/*]\ntab_width=3" },
    ]);
    expect(at("a.ts")).toEqual({
      indentSize: 2,
      tabWidth: 2,
      endOfLine: "LF",
    });
    expect(at("pkg/ui/a.ts")).toEqual({ indentSize: 8, tabWidth: 3 });
    expect(at("pkgs/a.ts").indentSize).toBe(2);
  });

  it("leaves out what makes no sense", () => {
    expect(
      styleOf(
        "[*]\nindent_size=0\nindent_style=both\nend_of_line=cr\nmax_line_length=off\nbroken\n[unclosed\n[a",
        "a",
      ),
    ).toEqual({});
    expect(styleOf("indent_size=4", "a")).toEqual({});
  });

  it("gives the same answer object for the same path", () => {
    const at = readEditorConfigs([
      { path: ".editorconfig", content: "[*]\nindent_size=4" },
    ]);
    expect(at("a")).toBe(at("a"));
  });
});
