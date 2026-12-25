import { describe, expect, it } from "vitest";

import { splitQuotes, toQuote } from "./quote";

describe("toQuote", () => {
  it("quotes every line, without the blank ones at the ends", () => {
    expect(toQuote("\n  \nOne\r\n\r\nTwo\n\n")).toBe("> One\n>\n> Two");
  });

  it("is empty when nothing but space is selected", () => {
    expect(toQuote(" \n ")).toBe("");
  });

  it("keeps the first line's indent, in a fence for code", () => {
    expect(toQuote("  a();\n  b();", { code: true })).toBe(
      "> ```\n>   a();\n>   b();\n> ```",
    );
  });

  it("uses a longer fence than the code has", () => {
    expect(toQuote("```\nx\n```", { code: true })).toBe(
      "> ````\n> ```\n> x\n> ```\n> ````",
    );
  });
});

describe("splitQuotes", () => {
  it("leaves a prompt without quotes as it is", () => {
    expect(splitQuotes("if a > b\n\n")).toEqual([
      { quote: false, text: "if a > b\n\n" },
    ]);
  });

  it("splits quotes from the words around them", () => {
    expect(splitQuotes("Look:\n> One\n>\n> Two\n\nWhy?")).toEqual([
      { quote: false, text: "Look:" },
      { quote: true, text: "One\n\nTwo" },
      { quote: false, text: "Why?" },
    ]);
  });

  it("shows quoted code without its fence", () => {
    expect(splitQuotes(toQuote("  a();", { code: true }))).toEqual([
      { quote: true, code: true, text: "  a();" },
    ]);
  });

  it("leaves lines of a code block alone", () => {
    const text = "```\n> npm test\n```";
    expect(splitQuotes(text)).toEqual([{ quote: false, text }]);
  });
});
