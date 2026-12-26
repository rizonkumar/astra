import { ensureSyntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";

import { getLanguage, loadLanguage } from "./languages";
import { wordUses } from "./symbol-uses";

/** Where the name at `|` is used, as line numbers. */
const linesOf = async (fileName: string, marked: string) => {
  const position = marked.indexOf("|");
  const state = EditorState.create({
    doc: marked.replace("|", ""),
    extensions: await loadLanguage(getLanguage(fileName)),
  });
  ensureSyntaxTree(state, state.doc.length, 5_000);
  return wordUses(state, position, [{ from: 0, to: state.doc.length }]).map(
    ({ from }) => state.doc.lineAt(from).number,
  );
};

describe("uses of a name by its text", () => {
  it("finds whole names, not text and comments", async () => {
    expect(
      await linesOf(
        "a.py",
        'to|tal = 1\n# total\nprint("total", total)\nsubtotal = 2\n',
      ),
    ).toEqual([1, 3]);
    expect(
      await linesOf("a.go", "var na|me = 1\nname = 2\nnames = 3\n"),
    ).toEqual([1, 2]);
  });

  it("follows classes and variables in CSS, not its own words", async () => {
    const css = ".car|d { color: red; }\n.card:hover { color: red; }\n";
    expect(await linesOf("a.css", css)).toEqual([1, 2]);
    expect(
      await linesOf("a.css", css.replace("|", "").replace("color", "col|or")),
    ).toEqual([]);
  });

  it("says nothing about keywords", async () => {
    expect(await linesOf("a.py", "retu|rn 1\nreturn 2\n")).toEqual([]);
  });
});
