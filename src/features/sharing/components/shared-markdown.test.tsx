import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const files: Record<string, object | null> = {
  photo: {
    name: "photo.png",
    binary: true,
    url: "https://storage.test/photo",
  },
  logo: { name: "logo.svg", binary: false, content: "<svg/>" },
  gone: null,
};
vi.mock("convex/react", () => ({
  useQuery: (_query: unknown, { fileId }: { fileId: string }) => files[fileId],
}));

import { SharedMarkdown } from "./shared-markdown";

const PATHS: Record<string, string> = {
  "docs/photo.png": "photo",
  "docs/logo.svg": "logo",
  "docs/gone.png": "gone",
  "LICENSE.md": "license",
};

const render = (content: string) =>
  renderToStaticMarkup(
    <SharedMarkdown
      token="t"
      content={content}
      path="docs/README.md"
      anchor={null}
      fileAt={(path) => (PATHS[path] as never) ?? null}
      onOpen={() => undefined}
    />,
  );

describe("SharedMarkdown", () => {
  it("loads no pictures from other sites, however they are written", () => {
    const html = render(
      [
        "![Build](https://a.test/x.png) ![b](//a.test/y.png)",
        "[![CI](https://a.test/ci.svg)](https://a.test/ci)",
        "![ref][r]",
        '<img src="https://a.test/z.png" alt="Logo">',
        '<picture><source srcset="https://a.test/s.png"></picture>',
        '<p style="background:url(https://a.test/bg)">Hi</p>',
        "[r]: https://a.test/r.png",
      ].join("\n\n"),
    );
    expect(html).not.toMatch(/<img|<source|srcset|url\(/);
    expect(html).toContain("(Image: Build)");
    expect(html).toContain("(Image: Logo)");
    expect(html).toContain("Hi");
  });

  it("keeps the places that links in the document lead to", () => {
    const html = render(
      '<a name="setup"></a>\n\n<a id="usage" href="https://a.test/">Usage</a>',
    );
    expect(html).toContain('<span id="user-content-setup">');
    expect(html).toMatch(/<a id="user-content-usage"[^>]*href="https:/);
  });

  it("renders the HTML that READMEs use", () => {
    const html = render(
      [
        '<div align="center"><h1>Flint &amp; co</h1><img src="photo.png" alt="Photo" width="80"></div>',
        "Press <kbd>K</kbd>, H<sub>2</sub>O<br>and more",
        "<details open><summary>More</summary>\n\n**Inside**\n\n</details>",
        '<table><tr><td colspan="2">Cell</td></tr></table>',
        "| a |\n|:-:|\n| b |",
        "- [x] done",
        "Note[^1]\n\n[^1]: Below",
      ].join("\n\n"),
    );
    expect(html).toMatch(/<div[^>]*text-align:center[^>]*>\s*<h1/);
    expect(html).toContain("Flint &amp; co");
    expect(html).toMatch(/<img[^>]*width="80"[^>]*storage\.test\/photo/);
    expect(html).toMatch(/<kbd[^>]*>K</);
    expect(html).toMatch(/<sub[^>]*>2</);
    expect(html).toContain("<br");
    expect(html).toMatch(/<details[^>]* open/);
    expect(html).toMatch(/<summary[^>]*>More</);
    expect(html).toContain("Inside");
    expect(html).toMatch(/<td[^>]*colSpan="2"/i);
    expect(html).toMatch(/<td[^>]*text-align:center/);
    expect(html).toMatch(/<input[^>]*type="checkbox"/);
    expect(html).toMatch(/id="user-content-[^"]*fn-1"/);
  });

  it("lets nothing in HTML load, run or pose as the page", () => {
    const html = render(
      [
        '<img srcset="https://a.test/1 2x" src="https://a.test/1" alt="One" onerror="alert(1)">',
        '<IMG SRC="https://a.test/2" ALT="Two">',
        '<picture><source srcset="https://a.test/3"><img src="photo.png" srcset="https://a.test/3 2x" longdesc="https://a.test/3"></picture>',
        '<video poster="https://a.test/4" src="https://a.test/4" autoplay></video><audio src="https://a.test/4"></audio>',
        '<svg><image href="https://a.test/5"/><script>alert(5)</script><a xlink:href="javascript:alert(5)">svg</a></svg>',
        '<style>@import "https://a.test/6"; body{display:none}</style>',
        '<link rel="stylesheet" href="https://a.test/7"><meta http-equiv="refresh" content="0;url=https://a.test/7"><base href="https://a.test/7">',
        '<iframe src="https://a.test/8" srcdoc="<img src=https://a.test/8>"></iframe><object data="https://a.test/8"></object><embed src="https://a.test/8">',
        '<table background="https://a.test/9"><tr><td background="https://a.test/9" style="background:url(https://a.test/9)">cell</td></tr></table>',
        '<form action="https://a.test/10"><input type="image" src="https://a.test/10"><input name="pw" type="password" value="x"><button formaction="https://a.test/10">Send</button></form>',
        '<div id="app" name="cookie" class="fixed inset-0" tabindex="0" title="t" itemprop="x">posing</div>',
        '<a href="javascript:alert(1)">js</a> <A HREF="JaVaScRiPt:alert(2)">JS</A> <a href="java&#10;script:alert(3)">nl</a> <a href="data:text/html,x" ping="https://a.test/11">data</a>',
        "<!-- hidden note --><scr<script>ipt>alert(12)</script>",
        '<div><b><img src="https://a.test/13" <p>broken',
      ].join("\n\n"),
    );
    expect(html).toContain("(Image: One)");
    expect(html).toContain("(Image: Two)");
    expect(html).toContain("posing");
    expect(html).toContain("cell");
    // Every tag that is left, without the text between them.
    const tags = (html.match(/<[a-z][^>]*>/g) ?? []).join("\n");
    expect(tags).not.toContain("a.test");
    expect(tags).not.toMatch(
      /<(?:picture|source|video|audio|svg:|image|style|script|link|meta|base|iframe|object|embed|form|button)/,
    );
    expect(tags).not.toMatch(
      /srcset|poster|longdesc|background|url\(|\son\w+=|javascript|data:text|action|ping=|itemprop|fixed|password|type="image"|id="app"|name=/i,
    );
    expect(tags.match(/<img/g)).toHaveLength(1);
    expect(tags).not.toContain("<a ");
    expect(html).not.toMatch(/hidden note|display:none|@import/);
  });

  it("shows the project's own pictures as far as they are shared", () => {
    const html = render(
      "![p](photo.png) ![l](./logo.svg) ![g](gone.png) ![env](../.env.png)",
    );
    expect(html).toContain('src="https://storage.test/photo"');
    expect(html).toContain('src="data:image/svg+xml,%3Csvg%2F%3E"');
    expect(html.match(/<img/g)).toHaveLength(2);
  });

  it("links to shared files and safe addresses only", () => {
    const html = render(
      "[a](../LICENSE.md) [b](../.env) [c](javascript:alert(1)) [d](https://a.test) [e](data:text/html,x)",
    );
    expect(html).toContain('title="LICENSE.md"');
    expect(html).toContain('href="https://a.test"');
    expect(html.match(/<a /g)).toHaveLength(2);
  });
});
