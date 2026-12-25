import { EditorSelection, EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { describe, expect, it } from "vitest";

import { transformText } from "../extensions/transform-text";
import {
  transformCase,
  transformLines,
  type TextTransform,
} from "./text-transforms";

describe("transformLines", () => {
  it("sorts with numbers in order, both ways", () => {
    const lines = ["item10", "apple", "item2", "Banana"];
    expect(transformLines(lines, "sortAscending")).toEqual([
      "apple",
      "Banana",
      "item2",
      "item10",
    ]);
    expect(transformLines(lines, "sortDescending")[0]).toBe("item10");
    expect(lines[0]).toBe("item10");
  });

  it("keeps the first of equal lines", () => {
    expect(
      transformLines(["b", "a", "b", " a", "a"], "removeDuplicates"),
    ).toEqual(["b", "a", " a"]);
  });

  it("joins with one space and keeps the first line's indent", () => {
    expect(transformLines(["  const a =", "", "    1;"], "join")).toEqual([
      "  const a = 1;",
    ]);
  });
});

describe("transformCase", () => {
  it.each([
    ["user_first-name", "camel", "userFirstName"],
    ["parseHTMLText", "snake", "parse_html_text"],
    ["UserName", "kebab", "user-name"],
    ["MAX_RETRIES", "camel", "maxRetries"],
    ["_private Name", "camel", "_privateName"],
    ["fooBar, bazQux", "snake", "foo_bar, baz_qux"],
    ["straße", "upper", "STRASSE"],
    ["ÀB", "lower", "àb"],
  ] as const)("%s to %s", (text, transform, expected) => {
    expect(transformCase(text, transform)).toBe(expected);
  });
});

describe("transformText", () => {
  const run = (
    doc: string,
    [anchor, head]: [number, number],
    transform: TextTransform,
    readOnly = false,
  ) => {
    let state = EditorState.create({
      doc,
      selection: EditorSelection.single(anchor, head),
      extensions: EditorState.readOnly.of(readOnly),
    });
    const view = {
      get state() {
        return state;
      },
      dispatch: (spec: Parameters<EditorState["update"]>[0]) => {
        state = state.update(spec).state;
      },
      focus: () => undefined,
    } as unknown as EditorView;
    const done = transformText(view, transform);
    const { from, to } = state.selection.main;
    return {
      done,
      doc: state.doc.toString(),
      selected: state.sliceDoc(from, to),
    };
  };

  it("takes whole lines, but not one the selection only touches", () => {
    expect(run("c\nb\na\nz", [0, 4], "sortAscending")).toEqual({
      done: true,
      doc: "b\nc\na\nz",
      selected: "b\nc",
    });
  });

  it("needs more than one line to sort, and joins the next without", () => {
    expect(run("b\na", [0, 0], "sortAscending").done).toBe(false);
    expect(run("b\n  a\nc", [0, 0], "join").doc).toBe("b a\nc");
    expect(run("b", [0, 0], "join").done).toBe(false);
  });

  it("changes the word at the cursor without a selection", () => {
    expect(run("let userName;", [6, 6], "snake")).toMatchObject({
      done: true,
      doc: "let user_name;",
      selected: "",
    });
  });

  it("leaves a file you can only read alone", () => {
    expect(run("b\na", [0, 3], "sortAscending", true)).toMatchObject({
      done: false,
      doc: "b\na",
    });
  });
});
