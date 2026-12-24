import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/features/projects/hooks/use-files", () => ({
  useFile: () => ({ name: "logo.svg", content: "<svg/>" }),
  useFileUrl: () => undefined,
}));

import { MarkdownDocument } from "../components/markdown-document";
import {
  offsetOfLine,
  resolveLink,
  slugOf,
  withoutFrontMatter,
} from "./document";

const render = (text: string, shared = false) =>
  renderToStaticMarkup(
    <MarkdownDocument
      text={text}
      context={{
        path: "docs/guide.md",
        fileAt: (path) =>
          ["docs/logo.svg", "README.md"].includes(path)
            ? ("id" as never)
            : null,
        follow: () => undefined,
        ...(shared && { PublicImage: () => null }),
      }}
    />,
  );

describe("MarkdownDocument", () => {
  it("marks blocks with their source line and headings with their anchor", () => {
    const html = render(
      "---\ntitle: x\n---\n# What's new?\n\ntext\n\n# What's new?\n",
    );
    expect(html).not.toContain("title: x");
    expect(html).toMatch(/<h1[^>]*data-line="4"[^>]*>/);
    expect(html).toMatch(/<h1[^>]*data-anchor="whats-new"/);
    expect(html).toMatch(/<h1[^>]*data-anchor="whats-new-1"/);
    expect(html).toMatch(/<p[^>]*data-line="6"/);
  });

  it("shows harmless HTML and drops the rest", () => {
    const html = render(
      '<p align="center"><img src="./logo.svg" width="100" onerror="alert(1)"></p>\n\n<script>alert(2)</script>\n\n<iframe src="https://a.test"></iframe>\n\n[x](javascript:alert(3))\n',
    );
    expect(html).toContain("data:image/svg+xml,%3Csvg%2F%3E");
    expect(html).toContain('width="100"');
    expect(html).toContain("text-align:center");
    expect(html).not.toMatch(/alert\(|<script|<iframe|onerror/);
  });

  it("links to files of the project and says when one is missing", () => {
    const html = render("[a](../README.md#x) [b](gone.md) [c](https://a.test)");
    expect(html).toContain('title="README.md"');
    expect(html).toContain("gone.md isn&#x27;t in this project");
    expect(html).toContain('href="https://a.test"');
  });
});

describe("a shared document", () => {
  const url = "https://example.com/a.css";
  /** The words left to read. */
  const words = (text: string) =>
    render(text, true)
      .replace(/<[^>]*>/g, " ")
      .replace(/\s+/g, " ")
      .trim();

  it.each([
    ["an import in a paragraph", `<style>@import url(${url}); b{}</style>`],
    ["quotes", `<style>@import '${url}'; b { color: red }</style>`],
    ["capitals", `<STYLE type="text/css">@import url(${url});</STYLE>`],
    ["several lines", `<style>\n@import url(${url});\nb {}\n</style>`],
    ["Markdown inside", `<style>*{} b > *{} \`c\` ${url} </style >`],
    ["a script", `<script>load("${url}"); go()</script>`],
  ])("shows no text of a style with %s", (_, html) => {
    expect(words(`Before ${html} after`)).toBe("Before after");
    expect(render(`Before ${html} after`, true)).not.toContain("example.com");
  });

  it("drops an unclosed style up to the end of its paragraph", () => {
    expect(words(`Before <style>@import url(${url}); b{}\n\nNext`)).toBe(
      "Before Next",
    );
  });

  it("keeps the text between and after two styles", () => {
    expect(
      words(
        `A <style>@import url(${url});</style> <b>bold</b> <style>i{}</style> end`,
      ),
    ).toBe("A bold end");
  });

  it("drops a style that is a block of its own", () => {
    expect(
      words(`Before\n\n<style>\n@import url(${url});\n</style>\n\nAfter`),
    ).toBe("Before After");
  });

  it("still shows a style tag written as code", () => {
    expect(words("Use `<style>` here")).toBe("Use &lt;style&gt; here");
  });
});

describe("document", () => {
  it("resolves links from the file they are in", () => {
    const at = (href: string) => resolveLink(href, "docs/a/guide.md");
    expect(at("../img/x%20y.png?raw=true")).toMatchObject({
      path: "docs/img/x y.png",
    });
    expect(at("/LICENSE")).toMatchObject({ path: "LICENSE" });
    expect(at("b.md#top")).toEqual({
      kind: "file",
      path: "docs/a/b.md",
      anchor: "top",
    });
    expect(at("#top")).toEqual({ kind: "anchor", name: "top" });
    expect(at("../../../x")).toBeNull();
    expect(at("data:text/html,x")).toBeNull();
  });

  it("names headings like GitHub", () => {
    expect(slugOf("Set-up & run (v2)")).toBe("set-up--run-v2");
    expect(slugOf("Über uns")).toBe("über-uns");
  });

  it("keeps line numbers without front matter", () => {
    expect(withoutFrontMatter("---\na: 1\n---\nx")).toBe("\n\n\nx");
    expect(withoutFrontMatter("a\n---\nb\n---\n")).toBe("a\n---\nb\n---\n");
  });

  it("finds a line's place between the blocks around it", () => {
    const blocks = [
      { line: 1, top: 0 },
      { line: 11, top: 100 },
    ];
    const end = { line: 21, top: 300 };
    expect(offsetOfLine(blocks, 6, end)).toBe(50);
    expect(offsetOfLine(blocks, 16, end)).toBe(200);
    expect(offsetOfLine(blocks, 40, end)).toBe(300);
  });
});
