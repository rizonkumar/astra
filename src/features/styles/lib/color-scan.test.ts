import { ensureSyntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";

import {
  getLanguage,
  loadLanguage,
} from "@/features/editor/extensions/languages";

import { scanColors } from "./color-scan";

const scan = async (path: string, doc: string, ranges?: [number, number][]) => {
  const state = EditorState.create({
    doc,
    extensions: await loadLanguage(getLanguage(path)),
  });
  ensureSyntaxTree(state, doc.length, 5_000);
  return scanColors(
    state,
    path,
    (ranges ?? [[0, doc.length]]).map(([from, to]) => ({ from, to })),
  );
};

/** What is found, and that each is really there. */
const colors = async (path: string, doc: string) =>
  (await scan(path, doc)).map(({ from, to, css }) => {
    expect(doc.slice(from, to).replaceAll("_", " ")).toBe(css);
    return css;
  });

describe("stylesheets", () => {
  it("finds colours in values, however they are written", async () => {
    expect(
      await colors(
        "a.css",
        `a { color: #fff; background: red url(#abc) no-repeat; }
         b { border: 1px solid rgb(1 2 3 / 50%); color: var(--x); }
         :root { --a: oklch(0.5 0.1 20); --b: tomato; --c: red carpet; }
         i { background: linear-gradient(to right, #000 0%, hsl(1, 2%, 3%)) }`,
      ),
    ).toEqual([
      "#fff",
      "red",
      "rgb(1 2 3 / 50%)",
      "var(--x)",
      "oklch(0.5 0.1 20)",
      "tomato",
      "#000",
      "hsl(1, 2%, 3%)",
    ]);
  });

  it("leaves selectors, comments, strings and other words alone", async () => {
    expect(
      await colors(
        "a.css",
        `#fab, a:not(#add) { grid-area: red; animation: tan 1s; font-family: Linen }
         /* color: #fff; */ a::before { content: "#fff"; }
         .red { transition: color 1s; color: currentColor; background: tan-ish }`,
      ),
    ).toEqual([]);
  });

  it("reads the parts of a mix by themselves", async () => {
    expect(
      await colors("a.css", "a { color: color-mix(in oklab, #fff, red 20%) }"),
    ).toEqual(["#fff", "red"]);
  });

  it("reads arbitrary values in @apply", async () => {
    expect(await colors("a.css", "a { @apply bg-[#abc] p-2; }")).toEqual([
      "#abc",
    ]);
  });

  it("knows SCSS and Less", async () => {
    expect(
      await colors(
        "a.scss",
        `$brand: #123; // was #456
         $all: (a: #789, "b": rgb(1, 2, 3));
         .a { &:hover { color: darken(#abc, 10%); } @include glow(#def); #{$x}: #fed; }`,
      ),
    ).toEqual(["#123", "#789", "rgb(1, 2, 3)", "#abc", "#def", "#fed"]);
    expect(
      await colors("a.less", "@brand: #123; .a { .mix(#456); color: @brand }"),
    ).toEqual(["#123", "#456"]);
  });
});

describe("code", () => {
  it("finds colour strings", async () => {
    expect(
      await colors(
        "a.tsx",
        `const a = { color: "#fff", border: "1px solid #ddd", b: 'rgb(1, 2, 3)' };
         const b = \`oklch(0.5 0.1 20)\`; const c = "var(--brand)";
         const d = <path fill="#abc" stroke="red" style={{ color: "#123456" }} />;`,
      ),
    ).toEqual([
      "#fff",
      "#ddd",
      "rgb(1, 2, 3)",
      "oklch(0.5 0.1 20)",
      "var(--brand)",
      "#abc",
      "red",
      "#123456",
    ]);
  });

  it("finds Tailwind's arbitrary values", async () => {
    expect(
      await colors(
        "a.tsx",
        `<a className="bg-[#fff] text-[rgb(1_2_3/50%)] shadow-[0_1px_2px_#0008] [color:#abc] p-2" />;
         cn("border-[#def]", \`from-[#123] \${on ? "to-[#456]" : ""}\`)`,
      ),
    ).toEqual([
      "#fff",
      "rgb(1 2 3/50%)",
      "#0008",
      "#abc",
      "#def",
      "#123",
      "#456",
    ]);
  });

  it("reads CSS in a template", async () => {
    expect(
      await colors(
        "a.tsx",
        "const A = styled.a`color: #fff; padding: ${p}px; background: ${on ? '#abc' : x}; border-color: red;`;",
      ),
    ).toEqual(["#fff", "#abc", "red"]);
  });

  it("leaves links, ids, numbers and words alone", async () => {
    expect(
      await colors(
        "a.tsx",
        `import x from "#abc"; el.querySelector("#fab"); // #fff
         const a = <a href="#add" id="fff" title="Fixes #123">#fff red</a>;
         const b = "see #123"; const c = "red"; const d = "issue #456 is done";`,
      ),
    ).toEqual([]);
  });
});

it("finds colours in HTML's styles, attributes and scripts", async () => {
  expect(
    await colors(
      "a.html",
      `<style>a { color: red }</style><a href="#abc" style="color: tan" class="bg-[#def]">
       <svg fill="#123"></svg><meta name="theme-color" content="#456"><script>let a = "#789"</script>`,
    ),
  ).toEqual(["red", "tan", "#def", "#123", "#456", "#789"]);
});

it("reads only the visible lines", async () => {
  const rule = "a { color: #abc; }\n";
  const found = await scan("a.css", rule.repeat(10_000), [[100_000, 100_190]]);
  expect(found.length).toBeGreaterThan(8);
  expect(found.length).toBeLessThan(13);
  expect(found[0].to).toBeGreaterThan(100_000);
});
