import { history, undo } from "@codemirror/commands";
import { ensureSyntaxTree } from "@codemirror/language";
import {
  EditorSelection,
  EditorState,
  Transaction,
  type TransactionSpec,
} from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { describe, expect, it } from "vitest";

import { getLanguage, loadLanguage } from "./languages";
import { linkedTags } from "./linked-tags";

const parsed = (state: EditorState) => {
  ensureSyntaxTree(state, state.doc.length, 5_000);
  return state;
};

/** `|` marks each cursor. */
const open = async (fileName: string, marked: string) => {
  const cursors: number[] = [];
  const doc = marked.replace(/\|/g, (_, at: number) => {
    cursors.push(at - cursors.length);
    return "";
  });
  return parsed(
    EditorState.create({
      doc,
      selection: EditorSelection.create(
        cursors.map((at) => EditorSelection.cursor(at)),
      ),
      extensions: [
        await loadLanguage(getLanguage(fileName)),
        EditorState.allowMultipleSelections.of(true),
        history(),
        linkedTags,
      ],
    }),
  );
};

const shown = ({ doc, selection }: EditorState) => {
  let text = doc.toString();
  for (const { head } of selection.ranges.toReversed()) {
    text = `${text.slice(0, head)}|${text.slice(head)}`;
  }
  return text;
};

const type = (state: EditorState, text: string) => {
  let next = state;
  for (const char of text) {
    next = parsed(
      next.update(next.replaceSelection(char), { userEvent: "input.type" })
        .state,
    );
  }
  return next;
};

const erase = (state: EditorState, count: number) => {
  let next = state;
  for (let i = 0; i < count; i++) {
    next = parsed(
      next.update(
        next.changeByRange(({ head }) => ({
          changes: { from: head - 1, to: head },
          range: EditorSelection.cursor(head - 1),
        })),
        { userEvent: "delete.backward" },
      ).state,
    );
  }
  return next;
};

describe("renaming a tag", () => {
  it.each([
    ["a.tsx", "const a = <div| id='x'><p>hi</p></div>;"],
    ["a.jsx", "const a = <div| id='x'><p>hi</p></div>;"],
    ["a.html", "<div| id='x'><p>hi</p></div>"],
    ["a.svg", "<div| id='x'><p>hi</p></div>"],
    ["a.md", "# A\n\n<div| id='x'>\n<p>hi</p>\n</div>\n"],
  ])("renames the closing tag in %s, also from nothing", async (name, text) => {
    const state = type(erase(await open(name, text), 3), "main");
    expect(shown(state)).toBe(
      text.replace("<div|", "<main|").replace("</div>", "</main>"),
    );
  });

  it("renames the opening tag from the closing one, cursor in place", async () => {
    const state = type(await open("a.html", "<b>x</b|>"), "ig");
    expect(shown(state)).toBe("<big>x</big|>");
  });

  it("knows names with dots, dashes and none at all", async () => {
    const edit = async (name: string, text: string, typed: string) =>
      shown(type(await open(name, text), typed));
    expect(await edit("a.tsx", "a = <Menu.It|em>x</Menu.Item>;", "s")).toBe(
      "a = <Menu.Its|em>x</Menu.Itsem>;",
    );
    expect(await edit("a.html", "<my-el|>x</my-el>", "s")).toBe(
      "<my-els|>x</my-els>",
    );
    expect(await edit("a.tsx", "a = <|>x</>;", "ul")).toBe("a = <ul|>x</ul>;");
  });

  it("still knows the pair when the cursor went away from an empty name", async () => {
    // As Vim's "cw" does between deleting and typing.
    let state = erase(await open("a.tsx", "a = <h2| id='x'>y</h2>;"), 2);
    const { head } = state.selection.main;
    state = state.update({ selection: { anchor: 0 } }).state;
    state = state.update({ selection: { anchor: head } }).state;
    expect(shown(type(state, "h4"))).toBe("a = <h4| id='x'>y</h4>;");
  });

  it("is one step to undo", async () => {
    let state = type(await open("a.html", "<p|>x</p>"), "r");
    expect(shown(state)).toBe("<pr|>x</pr>");
    undo({ state, dispatch: (tr) => (state = tr.state) });
    expect(state.doc.toString()).toBe("<p>x</p>");
  });

  it("works with a cursor in several elements", async () => {
    const state = type(await open("a.html", "<b|>1</b><b|>2</b>"), "r");
    expect(shown(state)).toBe("<br|>1</br><br|>2</br>");
  });
});

describe("leaving the other tag alone", () => {
  const unchanged = async (
    name: string,
    marked: string,
    edit: (state: EditorState) => TransactionSpec,
  ) => {
    const state = await open(name, marked);
    const spec = edit(state);
    return {
      actual: state.update(spec).state.doc.toString(),
      plain: state.changes(spec.changes).apply(state.doc).toString(),
    };
  };

  it("ends at a space, and doesn't take part in other people's edits", async () => {
    const spaced = type(await open("a.html", "<p|>x</p>"), " id");
    expect(shown(spaced)).toBe("<p id|>x</p>");
    const { actual, plain } = await unchanged("a.html", "<p|>x</p>", () => ({
      changes: { from: 2, insert: "r" },
      annotations: Transaction.remote.of(true),
    }));
    expect(actual).toBe(plain);
  });

  it("doesn't rename the element around a tag that is being typed", async () => {
    const state = type(
      await open("a.tsx", "a = (\n  <div>\n    |\n  </div>\n);"),
      "<divs",
    );
    expect(shown(state)).toBe("a = (\n  <div>\n    <divs|\n  </div>\n);");
  });

  it("keeps out when both are edited, or more than the name", async () => {
    for (const changes of [
      [
        { from: 1, to: 2, insert: "b" },
        { from: 6, to: 7, insert: "b" },
      ],
      [{ from: 0, to: 2, insert: "<b" }],
    ]) {
      const { actual, plain } = await unchanged("a.html", "<p|>x</p>", () => ({
        changes,
      }));
      expect(actual).toBe(plain);
    }
  });
});

describe("closing a tag as > is typed", () => {
  /** Types through the language's own handler, as the editor does. */
  const typeThrough = (start: EditorState, text: string) => {
    let state = start;
    const view = {
      get state() {
        return state;
      },
      composing: false,
      compositionStarted: false,
      dispatch: (...trs: (Transaction | readonly Transaction[])[]) => {
        for (const tr of trs.flat()) state = tr.state;
      },
    } as unknown as EditorView;
    const { from, to } = state.selection.main;
    const insert = () =>
      state.update(state.replaceSelection(text), { userEvent: "input.type" });
    const handled = state
      .facet(EditorView.inputHandler)
      .some((handler) => handler(view, from, to, text, insert));
    if (!handled) state = insert().state;
    return state;
  };

  it.each([
    ["a.tsx", "a = <Box|;", "a = <Box>|</Box>;"],
    ["a.jsx", "a = <div|;", "a = <div>|</div>;"],
    ["a.js", "a = <div|;", "a = <div>|</div>;"],
    ["a.html", "<div|", "<div>|</div>"],
    ["a.htm", "<br|", "<br>|"],
    ["a.svg", "<g|", "<g>|</g>"],
    ["a.md", "<div|", "<div>|</div>"],
    ["a.mdx", "<div|", "<div>|</div>"],
  ])("in %s", async (name, before, after) => {
    expect(shown(typeThrough(await open(name, before), ">"))).toBe(after);
  });
});
