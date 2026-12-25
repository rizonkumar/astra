import { history, undo } from "@codemirror/commands";
import { ensureSyntaxTree } from "@codemirror/language";
import { EditorSelection, EditorState } from "@codemirror/state";
import { beforeAll, describe, expect, it } from "vitest";

import { emmetKind, expandAbbreviation, loadEmmet } from "./emmet";
import { getLanguage, loadLanguage } from "./languages";

let emmet: Awaited<ReturnType<typeof loadEmmet>>;
beforeAll(async () => {
  emmet = await loadEmmet();
});

/** `|` marks each cursor. */
const open = async (fileName: string, marked: string) => {
  const cursors: number[] = [];
  const doc = marked.replace(/\|/g, (_, at: number) => {
    cursors.push(at - cursors.length);
    return "";
  });
  const state = EditorState.create({
    doc,
    selection: EditorSelection.create(
      cursors.map((at) => EditorSelection.cursor(at)),
    ),
    extensions: [
      await loadLanguage(getLanguage(fileName)),
      EditorState.allowMultipleSelections.of(true),
      history(),
    ],
  });
  ensureSyntaxTree(state, doc.length, 5_000);
  return state;
};

/** The text after Tab, or null when Tab is left to others. */
const tab = async (fileName: string, marked: string) => {
  let state = await open(fileName, marked);
  const done = expandAbbreviation(emmet, emmetKind(fileName)!, {
    state,
    dispatch: (tr) => (state = tr.state),
  });
  if (!done) return null;
  let text = state.doc.toString();
  for (const { from, to } of state.selection.ranges.toReversed()) {
    const selected = from === to ? "|" : `[${text.slice(from, to)}]`;
    text = text.slice(0, from) + selected + text.slice(to);
  }
  return text;
};

describe("HTML", () => {
  it.each([
    [
      "<main>\n  ul.list>li*2|\n</main>",
      '<main>\n  <ul class="list">\n    <li>|</li>\n    <li></li>\n  </ul>\n</main>',
    ],
    ["<p>a#x|</p>", '<p><a href="|" id="x"></a></p>'],
    ["section|", "<section>|</section>"],
    ["input:email|", '<input type="email" name="|" id="">'],
    [".card|", '<div class="card">|</div>'],
    ["my-tag.a|", '<my-tag class="a">|</my-tag>'],
    ["p{a \\{b\\}}|", "<p>a {b}</p>|"],
  ])("expands %j", async (before, after) => {
    expect(await tab("a.html", before)).toBe(after);
  });

  it("makes a page from ! at the start", async () => {
    expect(await tab("a.html", "!|")).toContain("<!DOCTYPE html>");
    expect(await tab("a.html", "<p>\n!|")).toBeNull();
  });

  it.each([
    "Hello world|",
    "Hello world.|",
    "Read it on a|",
    "example.com|",
    "Wow!|",
    "<div|",
    '<div class="p.x|">',
    "<!-- ul>li| -->",
    "|",
    "  |",
    "<script>\n  div.x|\n</script>",
    "p.a|bc",
    "li*5000.|",
  ])("leaves %j alone", async (text) => {
    expect(await tab("a.html", text)).toBeNull();
  });

  it("does CSS in style tags and attributes", async () => {
    expect(await tab("a.html", "<style>\n.a {\n  m10|\n}\n</style>")).toBe(
      "<style>\n.a {\n  margin: 10px;|\n}\n</style>",
    );
    expect(await tab("a.html", '<p style="df|">')).toBe(
      '<p style="display: flex;|">',
    );
  });
});

describe("JSX", () => {
  it("writes className, and closes every tag", async () => {
    expect(
      await tab("a.tsx", "const a = (\n) => <div>\n  .card>img|\n</div>;"),
    ).toBe(
      'const a = (\n) => <div>\n  <div className="card"><img src="|" alt="" /></div>\n</div>;',
    );
    expect(await tab("a.jsx", "const a = () => (\n  Card.big|\n);")).toBe(
      'const a = () => (\n  <Card className="big">|</Card>\n);',
    );
    expect(await tab("a.tsx", "function A() {\n  return ul>li|;\n}")).toBe(
      "function A() {\n  return <ul>\n    <li>|</li>\n  </ul>;\n}",
    );
  });

  it.each([
    "const x = props.a|",
    "items.map((a) => a.id|)",
    "const main = (\n  div.offsetWidth|\n);",
    "return a.b|",
    'const s = "div.card|"',
    "// ul>li|",
    "const a = <p>Hello|</p>;",
    "const a = <p>\n  Hello|\n</p>;",
    "div|",
    'const a = <p className="a.b|" />;',
    "type A = div.x|",
  ])("leaves %j alone", async (text) => {
    expect(await tab("a.tsx", text)).toBeNull();
  });
});

describe("CSS", () => {
  it.each([
    [".a {\n  m10-20|\n}", ".a {\n  margin: 10px 20px;|\n}"],
    [".a { df| }", ".a { display: flex;| }"],
    [".a { color: red; jcc| }", ".a { color: red; justify-content: center;| }"],
    [".a {\n  posa|;\n}", ".a {\n  position: absolute;|\n}"],
    [".a {\n  /* x */\n  p|\n}", ".a {\n  /* x */\n  padding: |;\n}"],
    [".a {\n  bgc|\n}", ".a {\n  background-color: [#fff];\n}"],
  ])("expands %j", async (before, after) => {
    expect(await tab("a.css", before)).toBe(after);
    expect(await tab("a.scss", before)).toBe(after);
    expect(await tab("a.less", before)).toBe(after);
  });

  it.each([
    "p|",
    ".a { color: re| }",
    ".a {\n  color:\n    red|\n}",
    ".a { /* m10| */ }",
    ".a {\n  hello|\n}",
    ".a {\n  li|\n}",
    ".a {\n  h1|\n}",
    ".a { }\nm10|",
    ".a {\n  m10| 5px;\n}",
  ])("leaves %j alone", async (text) => {
    expect(await tab("a.css", text)).toBeNull();
    expect(await tab("a.scss", text)).toBeNull();
  });
});

describe("editing", () => {
  it("expands at every cursor, or at none", async () => {
    expect(await tab("a.html", "p.a|\nb.c|\n")).toBe(
      '<p class="a">|</p>\n<b class="c">|</b>\n',
    );
    expect(await tab("a.html", "p.a|\nnothing here|\n")).toBeNull();
  });

  it("is one step to undo, back to the abbreviation", async () => {
    let state = await open("a.html", "p.|");
    state = state.update({
      changes: { from: 2, insert: "a" },
      selection: { anchor: 3 },
      userEvent: "input.type",
    }).state;
    const target = {
      get state() {
        return state;
      },
      dispatch: (tr: { state: EditorState }) => (state = tr.state),
    };
    expect(expandAbbreviation(emmet, "html", target)).toBe(true);
    undo(target);
    expect(state.doc.toString()).toBe("p.a");
  });

  it("knows which files it is for", () => {
    expect(emmetKind("a.TSX")).toBe("jsx");
    expect(emmetKind("a.ts")).toBeNull();
    expect(emmetKind("css")).toBeNull();
  });
});
