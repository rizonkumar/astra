import { css } from "@codemirror/lang-css";
import { ensureSyntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { expect, it } from "vitest";

import { colorNear } from "./colors";

const near = (marked: string) => {
  const at = marked.indexOf("|");
  const doc = marked.replace("|", "");
  const state = EditorState.create({
    doc,
    selection: { anchor: at },
    extensions: css(),
  });
  ensureSyntaxTree(state, doc.length, 1_000);
  return colorNear(state, "a.css")?.css ?? null;
};

it("finds the colour at the cursor, else the nearest on its line", () => {
  const border = "background: #fff; color: rgb(1 2 3)";
  expect(near(`a { ${border.replace("(1", "(|1")} }`)).toBe("rgb(1 2 3)");
  expect(near(`a { |${border} }`)).toBe("#fff");
  expect(near(`a { ${border} |}`)).toBe("rgb(1 2 3)");
  expect(near(`a { color: calc(|1); }\nb { color: #fff }`)).toBeNull();
});

it("skips one that can't be changed by hand", () => {
  expect(near("a { color: |var(--x); background: #abc }")).toBe("#abc");
});
