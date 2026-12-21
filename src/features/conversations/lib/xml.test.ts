import { describe, expect, it } from "vitest";

import { escapeXmlAttribute, escapeXmlText } from "./xml";

describe("escapeXmlAttribute", () => {
  it("escapes quotes, ampersands and angle brackets", () => {
    expect(escapeXmlAttribute('a"b&c<d')).toBe("a&quot;b&amp;c&lt;d");
  });

  it("leaves a plain path alone", () => {
    expect(escapeXmlAttribute("src/app/page.tsx")).toBe("src/app/page.tsx");
  });
});

describe("escapeXmlText", () => {
  it("neutralises a closing tag of the given name", () => {
    expect(escapeXmlText("x </file> y </FILE>", "file")).toBe(
      "x <\\/file> y <\\/FILE>",
    );
  });

  it("does not touch other tags or longer tag names", () => {
    expect(escapeXmlText("</div> </files>", "file")).toBe("</div> </files>");
  });
});
