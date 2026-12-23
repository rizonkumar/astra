import { describe, expect, it } from "vitest";

import {
  currentPrompt,
  hasPromptList,
  markedPrompts,
  promptLabel,
} from "./thread-prompts";

const user = (content: string) => ({
  role: "user" as const,
  content,
  attachments: undefined,
});
const reply = { ...user("ok"), role: "assistant" as const };
const thread = (prompts: number, canLoadEarlier = false) => ({
  messages: Array.from({ length: prompts }, () => [user("hi"), reply]).flat(),
  canLoadEarlier,
  loadingEarlier: false,
});

describe("hasPromptList", () => {
  it("is off for short threads", () => {
    expect(hasPromptList(thread(0))).toBe(false);
    expect(hasPromptList(thread(2))).toBe(false);
  });
  it("is on from three prompts, or with more to load", () => {
    expect(hasPromptList(thread(3))).toBe(true);
    expect(hasPromptList(thread(1, true))).toBe(true);
  });
});

describe("promptLabel", () => {
  it("puts a prompt on one line", () => {
    expect(promptLabel(user("Fix\n\n  the login "))).toBe("Fix the login");
  });
  it("names the files of a prompt without text", () => {
    const attachments = [{ name: "a.png" }, { name: "b.pdf" }] as never;
    expect(promptLabel({ ...user(" "), attachments })).toBe("a.png, b.pdf");
    expect(promptLabel(user(""))).toBe("Empty message");
  });
});

describe("currentPrompt", () => {
  it("is the last one above the line", () => {
    expect(currentPrompt([-400, -20, 300], 80, false)).toBe(1);
  });
  it("is the first before any reached it, the last at the end", () => {
    expect(currentPrompt([200, 300], 80, false)).toBe(0);
    expect(currentPrompt([-400, -20, 300], 80, true)).toBe(2);
  });
});

describe("markedPrompts", () => {
  it("marks all of a few, and those around the current of many", () => {
    expect(markedPrompts(5, 2, 10)).toEqual([0, 5]);
    expect(markedPrompts(30, 0, 10)).toEqual([0, 10]);
    expect(markedPrompts(30, 15, 10)).toEqual([10, 20]);
    expect(markedPrompts(30, 29, 10)).toEqual([20, 30]);
  });
});
