import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { MarkdownRenderer } from "../markdown-renderer";
import {
  looksLikeMath,
  markMath,
  readFormula,
  type Formula,
} from "./mark-math";
import { MAX_FORMULA_CHARS, renderMath } from "./render-math";

/** The formulas found in a text, in order. */
const found = (
  text: string,
  options?: Parameters<typeof markMath>[1],
): Formula[] =>
  [...markMath(text, options).matchAll(/`(\uE000[^`]*)`/g)].map(([, code]) =>
    readFormula(code)!,
  );
const texOf = (text: string) => found(text).map(({ tex }) => tex);

describe("markMath", () => {
  it("finds every way to write a formula", () => {
    expect(found("$$\nx = 1\n\ny\n$$")).toEqual([
      {
        tex: "x = 1\n\ny",
        display: true,
        pending: false,
        source: "$$\nx = 1\n\ny\n$$",
      },
    ]);
    expect(found("so \\(a_1|b\\) and")).toMatchObject([
      { tex: "a_1|b", display: false, source: "\\(a_1|b\\)" },
    ]);
    expect(
      found("\\[\n\\begin{matrix} a \\\\[4pt] b \\end{matrix}\n\\]"),
    ).toEqual([expect.objectContaining({ display: true })]);
    expect(found("$$E = mc^2$$")).toMatchObject([{ display: true }]);
    expect(found("it is $$E = mc^2$$ here")).toMatchObject([
      { display: false },
    ]);
    expect(
      texOf("$x$, $x^2$, $a_i$, $f(x) = 2x$, $O(n log n)$, $\\alpha$, $0$"),
    ).toEqual(["x", "x^2", "a_i", "f(x) = 2x", "O(n log n)", "\\alpha", "0"]);
  });

  it("leaves prices, shell, templates and escaped brackets alone", () => {
    for (const text of [
      "It costs $5 and that one $10.",
      "from $5-$10, or US$5/$6",
      "Between $5 to 10$ a month",
      "$HOME/bin:$PATH and $USER$",
      "Set $FOO_BAR or $A_B, then $1, $2",
      "${name} is ${price}$",
      "kill $$ and echo $$",
      "$Id$ $id$",
      "\\(optional\\) \\[WIP\\] \\[1\\] \\[text\\](https://x.test)",
      "\\$x^2\\$",
      "`$x^2$` and ``a ` $x^2$``",
      "```sh\necho $x^2$\n```",
      "~~~\n```\n$x^2$\n~~~",
      "> ```\n> $x^2$\n> ```",
      "text\n\n    $x^2$\n    $y^2$",
      "<pre>\n$x^2$\n</pre>",
      "<div>$x^2$\n</div>",
      "[a](https://x.test/$x^2$) https://x.test/$x^2$",
      "[a]: https://x.test/$x^2$",
      "$$\nHello there, this is text\n$$",
    ]) {
      expect(markMath(text)).toBe(text);
    }
  });

  it("goes on after code, lists and quotes", () => {
    expect(texOf("```\n$a^2$\n```\n$b^2$")).toEqual(["b^2"]);
    expect(texOf("- one\n\n    $$\n    x^2\n    $$")).toEqual(["x^2"]);
    expect(texOf("> $$\n> x\n> > y^2\n> $$")).toEqual(["x\n> y^2"]);
    expect(texOf("| a | b |\n|---|---|\n| $x^2$ | \\[y^2\\] |")).toEqual([
      "x^2",
      "y^2",
    ]);
  });

  it("holds a formula that is still being written", () => {
    const streaming = { streaming: true };
    expect(found("$$\nx = \\fr", streaming)).toMatchObject([
      { tex: "x = \\fr", display: true, pending: true },
    ]);
    expect(found("so \\(x^2\\", streaming)).toMatchObject([
      { tex: "x^2", pending: true },
    ]);
    expect(markMath("so \\", streaming)).toBe("so ");
    expect(markMath("so $", streaming)).toBe("so ");
    expect(markMath("costs $5", streaming)).toBe("costs $5");
    // Settled without its end, it is just text.
    expect(found("so \\(x^2")).toEqual([]);
  });

  it("keeps the lines that follow in place where asked", () => {
    const text = "a\n\n$$\nx^2\n$$\n\nb";
    expect(markMath(text, { keepLines: true }).split("\n")).toHaveLength(7);
  });

  it("stays quick on text made to be slow", () => {
    const started = performance.now();
    markMath("\\[a ".repeat(50_000) + "\\\\]");
    markMath("$$\n".repeat(50_000), { streaming: true });
    markMath("$a".repeat(50_000));
    markMath("$x^2$ ` `` ".repeat(10_000));
    markMath("$x^2$ <code> <!-- ](".repeat(20_000));
    expect(performance.now() - started).toBeLessThan(3_000);
  });
});

describe("MarkdownRenderer", () => {
  const render = (text: string) =>
    renderToStaticMarkup(<MarkdownRenderer>{text}</MarkdownRenderer>);

  it("keeps a formula away from Markdown", () => {
    const html = render("so \\(a*b*c_{1}\\) and\n\n\\[\na_1 + b_1\n\\]");
    expect(html).toContain("a*b*c_{1}");
    expect(html).toContain("a_1 + b_1");
    expect(html).not.toMatch(/<em>|\uE000/);
  });

  it("shows a math block as a formula", () => {
    expect(render("```math\nx^2\n```")).not.toContain("<figure");
  });
});

describe("renderMath", () => {
  it("makes HTML and MathML", () => {
    const html = renderMath("\\frac{a}{b}", true)!;
    expect(html).toContain("<math");
    expect(html).toContain("katex-display");
  });

  it("refuses links, pictures, HTML and what is broken or too much", () => {
    for (const tex of [
      "\\href{https://x.test}{a}",
      "\\url{https://x.test}",
      "\\includegraphics{https://x.test/a.png}",
      "\\htmlStyle{position:fixed}{a}",
      "\\frac{a",
      "\\def\\a{\\a\\a}\\a",
      "x".repeat(MAX_FORMULA_CHARS + 1),
      "{".repeat(1_500) + "}".repeat(1_500),
    ]) {
      const html = renderMath(tex, false);
      expect(html ?? "").not.toMatch(/href|<img|position:fixed/);
      if (!tex.startsWith("{")) expect(html).toBeNull();
    }
  });

  it("escapes what is in a formula", () => {
    const html = renderMath("\\text{<img src=x onerror=alert(1)>}", false)!;
    expect(html).not.toContain("<img");
  });
});
