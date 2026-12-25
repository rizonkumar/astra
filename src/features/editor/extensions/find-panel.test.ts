import { getSearchQuery, SearchQuery } from "@codemirror/search";
import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";

import { countMatches, findWidget, queryOf, shownSearch } from "./find-panel";

const NOTHING = new SearchQuery({ search: "" });
const PLAIN = {
  replace: "",
  caseSensitive: false,
  wholeWord: false,
  regexp: false,
};

describe("queryOf", () => {
  const code = 'text.split("\\n");\nnext();\n';
  const found = (query: SearchQuery) => {
    const state = EditorState.create({ doc: code });
    const { from, to } = countMatches(query, state);
    return from.map((start, index) => state.sliceDoc(start, to[index]));
  };

  it("finds a backslash and an n as they are typed", () => {
    const query = queryOf({ ...PLAIN, search: "\\n" }, NOTHING);
    expect(found(query)).toEqual(["\\n"]);
  });

  it("reads escapes in a pattern", () => {
    const query = queryOf({ ...PLAIN, search: "\\n", regexp: true }, NOTHING);
    expect(found(query)).toEqual(["\n", "\n"]);
  });

  it("keeps the line breaks of a selection", () => {
    const before = new SearchQuery({ search: ";\nnext", literal: true });
    const typed = shownSearch(before.search);
    expect(typed).toBe(";↵next");
    const query = queryOf({ ...PLAIN, search: `${typed}()` }, before);
    expect(found(query)).toEqual([";\nnext()"]);
  });

  it("finds the sign for a line break where the file has it", () => {
    expect(queryOf({ ...PLAIN, search: "↵" }, NOTHING).search).toBe("↵");
  });
});

it("looks for the selected text as it is", () => {
  const state = EditorState.create({
    doc: 'split("\\n")\n',
    selection: { anchor: 7, head: 9 },
    extensions: findWidget,
  });
  expect(countMatches(getSearchQuery(state), state).from).toEqual([7]);
});
