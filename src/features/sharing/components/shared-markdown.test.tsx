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

  it("shows HTML as its text, without comments and scripts", () => {
    const html = render(
      '<!-- secret -->\n\n<div align="center"><h1>Flint &amp; co</h1></div>\n\nA <b>bold</b> word\n\n<script>alert(1)</script>\n\n<iframe src="https://a.test"></iframe>',
    );
    expect(html).toContain("Flint &amp; co");
    expect(html).toMatch(/A\s+bold\s+word/);
    expect(html).not.toMatch(/secret|alert|<iframe|<b>|&lt;/);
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
