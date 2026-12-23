import { describe, expect, it } from "vitest";

import { fileHunks, rawLines, showLine, stageHunk, unstageHunk } from "./hunks";

const lines = (from: number, to: number, eol = "\n") =>
  Array.from(
    { length: to - from + 1 },
    (_, i) => `line ${from + i}${eol}`,
  ).join("");

describe("staging single changes", () => {
  const cases: [string, string, string][] = [
    [
      "two changes",
      lines(1, 20),
      lines(1, 20)
        .replace("line 2\n", "two\n")
        .replace("line 18\n", "eighteen\n"),
    ],
    [
      "CRLF",
      lines(1, 9, "\r\n"),
      lines(1, 9, "\r\n").replace("line 1\r", "a\r"),
    ],
    ["mixed endings", "a\r\nb\nc\r\nd\n", "a\nb\nc\r\nD\r\n"],
    ["newline added at the end", "a\nb", "a\nb\n"],
    ["newline removed at the end", "a\nb\nc\n", "x\nb\nc"],
    ["lines appended after an unterminated one", "a\nz", "A\na\nz\nmore"],
    ["emptied", "a\nb\n", ""],
    ["new file", "", "a\r\nb"],
    ["only a newline", "", "\n"],
    ["BOM", "\uFEFFa\nb\n", "\uFEFFa\nc\n"],
  ];

  it.each(cases)("%s: staging every change gives the file", (_, base, next) => {
    let index = base;
    for (let guard = 0; guard < 50; guard++) {
      const [hunk] = fileHunks(index, next) ?? [];
      if (!hunk) break;
      index = stageHunk(index, hunk)!;
    }
    expect(index).toBe(next);
  });

  it.each(cases)("%s: unstaging every change gives the base", (_, base, to) => {
    let index = to;
    for (let guard = 0; guard < 50; guard++) {
      const hunk = fileHunks(base, index)?.at(-1);
      if (!hunk) break;
      index = unstageHunk(index, hunk)!;
    }
    expect(index).toBe(base);
  });

  it("stages one change and leaves the other unstaged", () => {
    const base = lines(1, 20, "\r\n");
    const next = base
      .replace("line 2\r", "two\r")
      .replace("line 18\r", "18th\r");
    const [, second] = fileHunks(base, next)!;
    const index = stageHunk(base, second)!;
    expect(index).toBe(base.replace("line 18\r", "18th\r"));
    expect(fileHunks(index, next)).toHaveLength(1);
    expect(fileHunks(base, index)).toHaveLength(1);
  });

  it("refuses a change whose lines moved on", () => {
    const [hunk] = fileHunks("a\nb\n", "a\nB\n")!;
    expect(stageHunk("a\nsomething else\n", hunk)).toBeNull();
    expect(unstageHunk("a\nsomething else\n", hunk)).toBeNull();
  });

  it("keeps each line's ending and shows what it is", () => {
    expect(rawLines("a\r\nb\n\nc")).toEqual(["a\r\n", "b\n", "\n", "c"]);
    expect(showLine("a\r\n")).toEqual({ text: "a", ending: "crlf" });
    expect(showLine("c")).toEqual({ text: "c", ending: "none" });
  });
});
