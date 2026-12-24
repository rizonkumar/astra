import { describe, expect, it } from "vitest";

import { diffLines, toRows, type DiffLine } from "./diff";
import {
  lineChanges,
  longestLine,
  splitAtMarks,
  toSplitRows,
} from "./diff-words";

const compare = (before: string[], after: string[]) => {
  const lines = diffLines(before, after);
  const changes = lineChanges(lines);
  const marked = (type: DiffLine["type"]) =>
    lines
      .filter((line) => line.type === type)
      .map((line) =>
        (changes.marks.get(line) ?? []).map(([from, to]) =>
          line.text.slice(from, to),
        ),
      );
  return { lines, ...changes, del: marked("del"), add: marked("add") };
};

describe("lineChanges", () => {
  it("marks only the words that changed", () => {
    const { del, add } = compare(
      ["const total = sum(items);"],
      ["const total = count(items, 2);"],
    );
    expect(del).toEqual([["sum"]]);
    expect(add).toEqual([["count", ", 2"]]);
  });

  it("joins changed words that only have spaces between them", () => {
    const { add } = compare(
      ["return the old value here;"],
      ["return a new value here;"],
    );
    expect(add).toEqual([["a new"]]);
  });

  it("leaves lines alone that have little in common", () => {
    const { marks, pairs } = compare(
      ["import fs from 'node:fs';"],
      ["export const answer = 42;"],
    );
    expect(marks.size).toBe(0);
    expect(pairs.size).toBe(0);
  });

  it("pairs by what lines share, not by their order in the change", () => {
    const { pairs, add } = compare(
      ["  color: red;", "  margin: 0 auto;"],
      ["  /* centred */", "  color: blue;", "  margin: 0 auto 1rem;"],
    );
    expect([...pairs].map(([a, b]) => [a.text, b.text])).toEqual([
      ["  color: red;", "  color: blue;"],
      ["  margin: 0 auto;", "  margin: 0 auto 1rem;"],
    ]);
    expect(add).toEqual([[], ["blue"], [" 1rem"]]);
  });

  it("marks a changed indent", () => {
    const { del, add } = compare(["  run();"], ["    run();"]);
    expect(del).toEqual([["  "]]);
    expect(add).toEqual([["    "]]);
  });

  it("marks nothing in blank and in very long lines", () => {
    const long = "word ".repeat(400);
    const { marks } = compare(["", `${long}a`], ["  ", `${long}b`]);
    expect(marks.size).toBe(0);
  });

  it("reads the text a line shows", () => {
    const lines = diffLines(["a b c\r\n"], ["a b d\n"]);
    const { marks } = lineChanges(lines, ({ text }) => text.trimEnd());
    expect([...marks.values()]).toEqual([[[4, 5]], [[4, 5]]]);
  });

  it("stays quick on a huge rewrite", () => {
    const line = (word: string, index: number) =>
      Array.from({ length: 60 }, (_, i) => `${i % 3 ? "keep" : word}${i}`).join(
        " ",
      ) + index;
    const texts = (word: string) =>
      Array.from({ length: 3000 }, (_, index) => line(word, index));
    const started = performance.now();
    compare(texts("old"), texts("new"));
    expect(performance.now() - started).toBeLessThan(5000);
  });
});

describe("splitAtMarks", () => {
  it("keeps the colours and cuts at the marks", () => {
    expect(
      splitAtMarks(
        [
          ["const", "kw"],
          [" total", null],
        ],
        [[3, 8]],
      ),
    ).toEqual([
      { text: "con", className: "kw", marked: false },
      { text: "st", className: "kw", marked: true },
      { text: " to", className: null, marked: true },
      { text: "tal", className: null, marked: false },
    ]);
  });
});

describe("toSplitRows", () => {
  const split = (before: string[], after: string[]) => {
    const lines = diffLines(before, after);
    const rows = toRows(lines);
    return { rows, split: toSplitRows(rows, lineChanges(lines).pairs) };
  };
  const shown = (rows: ReturnType<typeof toSplitRows>) =>
    rows.map((row) =>
      row.kind === "gap"
        ? row.hidden
        : [row.left?.line.text ?? null, row.right?.line.text ?? null],
    );

  it("puts paired lines next to each other", () => {
    const { split: rows } = split(
      ["top", "color: red;", "end"],
      ["top", "/* new */", "color: blue;", "end"],
    );
    expect(shown(rows)).toEqual([
      ["top", "top"],
      [null, "/* new */"],
      ["color: red;", "color: blue;"],
      ["end", "end"],
    ]);
  });

  it("shows every line once per side and keeps the gaps", () => {
    const before = Array.from({ length: 30 }, (_, i) => `line ${i}`);
    const after = before.with(15, "something else").toSpliced(20, 2);
    const { rows, split: result } = split(before, after);
    const texts = (side: "left" | "right") =>
      result.flatMap((row) =>
        row.kind === "lines" && row[side] ? [row[side].line.text] : [],
      );
    const unified = (skip: string) =>
      rows.flatMap((row) =>
        row.kind === "line" && row.line.type !== skip ? [row.line.text] : [],
      );
    expect(texts("left")).toEqual(unified("add"));
    expect(texts("right")).toEqual(unified("del"));
    expect(result.filter((row) => row.kind === "gap")).toHaveLength(2);
  });

  it("says where each change starts and which line ends it", () => {
    const { rows, split: result } = split(
      ["a", "color: red;", "z"],
      ["a", "/* new */", "color: blue;", "z"],
    );
    const change = result.filter(
      (row) => row.kind === "lines" && row.left !== row.right,
    );
    const first = change[0];
    const last = change.at(-1);
    const changed = rows.flatMap((row, index) =>
      row.kind === "line" && row.line.type !== "context" ? [index] : [],
    );
    expect(first.kind === "lines" && first.start).toBe(changed[0]);
    const end = rows[changed.at(-1)!];
    expect(last?.kind === "lines" && last.end).toBe(
      end.kind === "line" && end.line,
    );
  });
});

describe("longestLine", () => {
  const columns = (...lines: string[]) =>
    longestLine(toRows(diffLines([], lines)));

  it("counts the longest line, with room for tabs and wide characters", () => {
    expect(columns("ab", "abcd")).toBe(4);
    expect(columns("\tab")).toBe(10);
    expect(columns("日本")).toBe(4);
    expect(columns()).toBe(0);
  });
});
