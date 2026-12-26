import { css } from "@codemirror/lang-css";
import { javascript } from "@codemirror/lang-javascript";
import { markdown } from "@codemirror/lang-markdown";
import { EditorState, type Extension } from "@codemirror/state";
import { describe, expect, it } from "vitest";

import { currentItem } from "@/features/workbench/lib/current-item";

import { getOutline } from "./outline";

const outline = (doc: string, language: Extension) =>
  getOutline(EditorState.create({ doc, extensions: [language] }));

describe("the outline", () => {
  const items = outline(
    `const LIMIT = 3;
export const App = () => {
  return null;
};
class Store {
  load() {
    return 1;
  }
}

const last = function () {};
`,
    javascript({ jsx: true, typescript: true }),
  );

  it("calls a variable that holds a function one", () => {
    expect(items.map(({ label, kind, depth }) => [label, kind, depth])).toEqual(
      [
        ["LIMIT", "variable", 0],
        ["App", "function", 0],
        ["Store", "class", 0],
        ["load", "method", 1],
        ["last", "function", 0],
      ],
    );
  });

  it("knows the innermost item a line is in, and when it is in none", () => {
    const at = (line: number) => currentItem(items, line)?.label ?? null;
    expect([1, 3, 5, 7, 9, 10, 11].map(at)).toEqual([
      "LIMIT",
      "App",
      "Store",
      "load",
      "Store",
      null,
      "last",
    ]);
  });

  it("has headings, which go on to the next one, and CSS rules", () => {
    const headings = outline("# One\n\ntext\n\n## Two\n\nmore\n", markdown());
    expect(headings.map(({ label }) => label)).toEqual(["One", "Two"]);
    expect(currentItem(headings, 3)?.label).toBe("One");
    expect(currentItem(headings, 7)?.label).toBe("Two");
    expect(outline("a:hover { color: red }", css())[0]).toMatchObject({
      label: "a:hover",
      kind: "rule",
    });
  });
});
