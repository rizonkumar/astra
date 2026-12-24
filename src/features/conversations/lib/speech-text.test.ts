import { describe, expect, it } from "vitest";

import {
  MAX_PART_CHARS,
  pickVoice,
  speechLanguage,
  speechParts,
} from "./speech-text";

describe("speechParts", () => {
  it("reads text without its Markdown", () => {
    expect(
      speechParts(
        "## Done\n\nI **changed** the _button_ in `my_file_name.ts`, see [the docs](https://x.test/a).\n\n- [x] one\n- two\n\n1. three\n",
      ),
    ).toEqual([
      "Done.",
      "I changed the button in my_file_name.ts, see the docs.",
      "one.",
      "two.",
      "three.",
    ]);
  });

  it("names code, diagrams and formulas and skips them", () => {
    expect(
      speechParts(
        "Look:\n```tsx src/app/page.tsx\nconst a = 1;\n\n# x\n```\n```mermaid\ngraph TD\n```\n~~~\n```\n~~~\n$$\n\\frac{a}{b}\n$$\nwith \\(x = 2\\)",
      ),
    ).toEqual([
      "Look:",
      "Code block, page.tsx, skipped.",
      "Diagram, skipped.",
      "Code block, skipped.",
      "formula with x = 2.",
    ]);
  });

  it("reads tables row by row and addresses by their site", () => {
    expect(
      speechParts(
        "| a | b |\n|---|---|\n| 1 | 2 |\n\n---\nhttps://x.test/long?q=1",
      ),
    ).toEqual(["a, b.", "1, 2.", "link to x.test."]);
  });

  it("keeps every part short and loses no word", () => {
    const text = `${"word, and another ".repeat(60)}end. Short one. ${"x".repeat(500)}`;
    const parts = speechParts(text);
    expect(Math.max(...parts.map((part) => part.length))).toBeLessThanOrEqual(
      MAX_PART_CHARS,
    );
    expect(parts.join("").replace(/\s/g, "")).toBe(
      `${text.replace(/\s/g, "")}.`,
    );
    expect(speechParts("```\nunclosed")).toEqual(["Code block, skipped."]);
    expect(speechParts("---\n\n***")).toEqual([]);
  });
});

describe("voices", () => {
  const voice = (name: string, lang: string, extra = {}) => ({
    name,
    lang,
    localService: true,
    default: false,
    ...extra,
  });

  it("follows the letters of the text", () => {
    expect(speechLanguage("Hello there", "de-DE")).toBe("de-DE");
    expect(speechLanguage("Hello there", "ja-JP")).toBe("en");
    expect(speechLanguage("これは文章です", "en-US")).toBe("ja");
    expect(speechLanguage("Привіт усім", "uk-UA")).toBe("uk-UA");
  });

  it("never picks a voice that sends the text away", () => {
    const away = voice("Google US English", "en-US", { localService: false });
    expect(pickVoice([away], "en-US")).toBeNull();
    expect(
      pickVoice(
        [away, voice("Albert", "en-US"), voice("Samantha", "en_US")],
        "en-US",
      )?.name,
    ).toBe("Samantha");
  });
});
