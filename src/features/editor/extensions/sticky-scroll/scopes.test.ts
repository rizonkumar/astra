import { css } from "@codemirror/lang-css";
import { html } from "@codemirror/lang-html";
import { javascript } from "@codemirror/lang-javascript";
import { markdown } from "@codemirror/lang-markdown";
import { python } from "@codemirror/lang-python";
import { yaml } from "@codemirror/lang-yaml";
import { ensureSyntaxTree, StreamLanguage } from "@codemirror/language";
import { go } from "@codemirror/legacy-modes/mode/go";
import { EditorState, type Extension } from "@codemirror/state";
import { describe, expect, it } from "vitest";

import { enclosingScopes, stickyScopes } from "./scopes";

const stateOf = (doc: string, language: Extension) => {
  const state = EditorState.create({ doc, extensions: language });
  ensureSyntaxTree(state, state.doc.length, 5_000);
  // On a busy machine the first parse stops early; an update takes the rest.
  return state.update({}).state;
};

/** The text of the lines that open the blocks around `line`. */
const around = (doc: string, language: Extension, line: number) => {
  const state = stateOf(doc, language);
  return enclosingScopes(state, line).map((scope) =>
    state.doc.line(scope.line).text.trim(),
  );
};

const tsx = javascript({ typescript: true, jsx: true });

describe("enclosing blocks", () => {
  const CODE = `export class Cart {
  @log({ level: 1 })
  add(
    item: Item,
  ) {
    if (item) {
      save(item);
    } else {
      fail();
    }

  }
}
const after = 1;
`;

  it("names a declaration's first line, not the one with its brace", () => {
    expect(around(CODE, tsx, 7)).toEqual([
      "export class Cart {",
      "add(",
      "if (item) {",
    ]);
  });

  it("tells the branches of an if apart", () => {
    expect(around(CODE, tsx, 9)).toEqual([
      "export class Cart {",
      "add(",
      "} else {",
    ]);
  });

  it("keeps a block through its empty and its last line, and no longer", () => {
    expect(around(CODE, tsx, 11)).toEqual(["export class Cart {", "add("]);
    expect(around(CODE, tsx, 13)).toEqual(["export class Cart {"]);
    expect(around(CODE, tsx, 14)).toEqual([]);
    expect(around(CODE, tsx, 1)).toEqual([]);
  });

  it("counts blocks opened on one line once", () => {
    const doc = "describe(() => { [{\n a: 1,\n}] })";
    expect(around(doc, tsx, 2)).toHaveLength(1);
  });

  it("follows JSX, HTML, CSS, Python and YAML", () => {
    expect(
      around(
        "const A = () => (\n  <ul>\n    <li\n    >x</li>\n  </ul>\n)",
        tsx,
        3,
      ),
    ).toEqual(["<ul>"]);
    expect(around("<div>\n<p>\nx\n</p>\n</div>", html(), 3)).toEqual([
      "<div>",
      "<p>",
    ]);
    expect(
      around("@media print {\n  a {\n    top: 0;\n  }\n}", css(), 3),
    ).toEqual(["@media print {", "a {"]);
    expect(
      around(
        "@cached\ndef a(\n  b,\n):\n  if b:\n    c()\n  else:\n    d()",
        python(),
        8,
      ),
    ).toEqual(["def a(", "else:"]);
    expect(around("jobs:\n  test:\n    runs-on: x", yaml(), 3)).toEqual([
      "jobs:",
      "test:",
    ]);
  });

  it("nests Markdown headings and leaves paragraphs alone", () => {
    const doc = "# A\n\n## B\n\none\ntwo\n\n### C\n\nx\n\n## D\n\nlast";
    expect(around(doc, markdown(), 6)).toEqual(["# A", "## B"]);
    expect(around(doc, markdown(), 10)).toEqual(["# A", "## B", "### C"]);
    expect(around(doc, markdown(), 14)).toEqual(["# A", "## D"]);
    expect(enclosingScopes(stateOf(doc, markdown()), 10)).toEqual([
      { line: 1, end: 14 },
      { line: 3, end: 11 },
      { line: 8, end: 11 },
    ]);
  });

  it("goes by indentation where the grammar has no tree", () => {
    const doc = `package main

func run(
\ta int,
) error {
\tfor {
\t\t// note
\t\twork()
\t}

\treturn nil
}

var x = 1`;
    const language = StreamLanguage.define(go);
    expect(around(doc, language, 8)).toEqual(["func run(", "for {"]);
    expect(around(doc, language, 9)).toEqual(["func run(", "for {"]);
    expect(around(doc, language, 10)).toEqual(["func run("]);
    expect(around(doc, language, 14)).toEqual([]);
    expect(enclosingScopes(stateOf(doc, language), 8)).toEqual([
      { line: 3, end: 12 },
      { line: 6, end: 9 },
    ]);
  });

  it("has none in plain text", () => {
    expect(around("a\n  b\n    c", [], 3)).toEqual([]);
  });

  it("stays quick far down a large file", () => {
    const block = "function a() {\n  if (b) {\n    c();\n  }\n}\n";
    const state = stateOf(block.repeat(8_000), tsx);
    const started = performance.now();
    for (let line = 20_000; line < 20_500; line++) enclosingScopes(state, line);
    expect(performance.now() - started).toBeLessThan(500);
  });
});

describe("rows that stay on top", () => {
  // 1 class { 2 method { 3..6 7 } 8 other { 9 10 } 11 }
  const scopesOf = (line: number) => [
    ...(line > 1 && line <= 11 ? [{ line: 1, end: 11 }] : []),
    ...(line > 2 && line <= 7 ? [{ line: 2, end: 7 }] : []),
    ...(line > 8 && line <= 10 ? [{ line: 8, end: 10 }] : []),
  ];
  const rowsAt = (top: number, max = 5) =>
    stickyScopes(max, (row) => top + row, scopesOf).map(({ line }) => line);

  it("shows a block's line once it is covered", () => {
    expect(rowsAt(1)).toEqual([]);
    expect(rowsAt(2)).toEqual([1, 2]);
    expect(rowsAt(4)).toEqual([1, 2]);
  });

  it("lets go when the text under a row is past its block", () => {
    expect(rowsAt(6)).toEqual([1, 2]);
    expect(rowsAt(7)).toEqual([1]);
    expect(rowsAt(8)).toEqual([1, 8]);
    expect(rowsAt(12)).toEqual([]);
  });

  it("shows no more than there is room for", () => {
    expect(rowsAt(4, 1)).toEqual([1]);
    expect(rowsAt(4, 0)).toEqual([]);
  });
});
