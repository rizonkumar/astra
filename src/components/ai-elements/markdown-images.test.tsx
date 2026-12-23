import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";

import { MarkdownRenderer } from "./markdown-renderer";

const render = (text: string, images?: boolean) =>
  renderToStaticMarkup(
    <MarkdownRenderer images={images}>{text}</MarkdownRenderer>,
  );

it("loads no pictures where they are off, however they are written", () => {
  for (const text of [
    "![chart](https://x.test/p.png)",
    "![chart][a]\n\n[a]: https://x.test/p.png",
    // Fences that don't pair up the way they look.
    "~~~\n```\n~~~\n![chart](https://x.test/p.png)",
  ]) {
    expect(render(text)).toContain("<img");
    const html = render(text, false);
    expect(html).toContain("(Image: chart)");
    expect(html).not.toMatch(/<img|<link|x\.test/);
  }
});

it("never makes a script or an unsafe link", () => {
  const html = render(
    "[a](javascript:alert(1)) [b](data:text/html,x)\n\n<img src=x onerror=alert(1)>\n\n<script>alert(1)</script>",
    false,
  );
  expect(html).not.toMatch(/href=|<script|<img/);
});
