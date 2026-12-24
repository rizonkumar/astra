import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";

import { MarkdownRenderer } from "./markdown-renderer";

const render = (text: string, streaming = false) =>
  renderToStaticMarkup(
    <MarkdownRenderer streaming={streaming}>{text}</MarkdownRenderer>,
  );

it("leaves a mark that is never closed as text, once the reply is there", () => {
  for (const text of ["Set ${A}_${B} and go on", "a *b and c", "2 **3 and 4"]) {
    expect(render(text)).not.toMatch(/<em|<strong|data-streamdown="strong"/);
  }
  expect(render("a *b* c")).toContain("<em");
  // While it is written, the rest of the text is taken to be in it.
  expect(render("a *b", true)).toContain("<em");
});
