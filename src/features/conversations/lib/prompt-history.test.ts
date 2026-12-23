import { describe, expect, it } from "vitest";

import { promptsOf, recallPrompt } from "./prompt-history";

const prompts = ["first", "two\nlines", "last"];

const press = (
  key: "ArrowUp" | "ArrowDown",
  value: string,
  index: number | null,
  caret = value.length,
) =>
  recallPrompt({
    prompts,
    index,
    value,
    selectionStart: caret,
    selectionEnd: caret,
    key,
  });

describe("recallPrompt", () => {
  it("starts from an empty input only", () => {
    expect(press("ArrowUp", "", null)).toEqual({ index: 2, value: "last" });
    expect(press("ArrowUp", "draft", null)).toBeNull();
    expect(press("ArrowDown", "", null)).toBeNull();
  });

  it("walks back and forward, ending empty", () => {
    expect(press("ArrowUp", "last", 2)).toEqual({
      index: 1,
      value: "two\nlines",
    });
    expect(press("ArrowDown", "last", 2)).toEqual({ index: null, value: "" });
    expect(press("ArrowUp", "first", 0)).toBeNull();
  });

  it("leaves the arrows to the caret inside a prompt of several lines", () => {
    expect(press("ArrowUp", "two\nlines", 1)).toBeNull();
    expect(press("ArrowUp", "two\nlines", 1, 0)?.value).toBe("first");
    expect(press("ArrowDown", "two\nlines", 1, 2)).toBeNull();
    expect(press("ArrowDown", "two\nlines", 1)?.value).toBe("last");
  });

  it("stops once the prompt was edited", () => {
    expect(press("ArrowUp", "last!", 2)).toBeNull();
  });
});

describe("promptsOf", () => {
  it("keeps the user's prompts without immediate repeats", () => {
    expect(
      promptsOf([
        { role: "user", content: "a" },
        { role: "assistant", content: "b" },
        { role: "user", content: "a" },
        { role: "user", content: "" },
        { role: "user", content: "c" },
      ]),
    ).toEqual(["a", "c"]);
  });
});
