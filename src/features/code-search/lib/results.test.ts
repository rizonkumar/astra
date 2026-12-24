import { describe, expect, it } from "vitest";

import type { Id } from "../../../../convex/_generated/dataModel";
import { groupByFile, splitByCloseness } from "./results";

const split = (scores: number[]) => {
  const { close, weak } = splitByCloseness(
    scores.map((score) => ({ score, closeness: null })),
  );
  return [close.length, weak.length];
};

describe("which results are weak", () => {
  it("is the same for models that spread their scores differently", () => {
    const shape = [1, 0.9, 0.6, 0.4, 0.2, 0.1, 0];
    const wide = shape.map((part) => 0.12 + part * 0.4);
    const narrow = shape.map((part) => 0.7 + part * 0.12);
    const negative = shape.map((part) => -0.2 + part * 0.3);
    for (const scores of [wide, narrow, negative]) {
      expect(split(scores)).toEqual([3, 4]);
    }
  });

  it("is all of them when even the best is no match", () => {
    const poor = splitByCloseness(
      [0.62, 0.61, 0.55, 0.5].map((score) => ({ score, closeness: 0.02 })),
    );
    expect(poor.close).toEqual([]);
    expect(poor.weak.map(({ score }) => score)).toEqual([
      0.62, 0.61, 0.55, 0.5,
    ]);
    // Also when there is just one.
    expect(splitByCloseness([{ score: 0.9, closeness: 0 }]).weak).toHaveLength(
      1,
    );
  });

  it("is also a poor one among good ones", () => {
    const { close, weak } = splitByCloseness([
      { score: 0.8, closeness: 0.5 },
      { score: 0.62, closeness: 0.05 },
    ]);
    expect([close.length, weak.length]).toEqual([1, 1]);
  });

  it("always shows the best one when closeness wasn't measured", () => {
    expect(split([0.8, 0.31, 0.3, 0.3, 0.3])).toEqual([1, 4]);
    expect(split([0.01])).toEqual([1, 0]);
    expect(split([])).toEqual([0, 0]);
  });

  it("folds nothing away when there are few, or none stands out", () => {
    expect(split([0.8, 0.2, 0.1])).toEqual([3, 0]);
    expect(split([0.41, 0.41, 0.405, 0.4, 0.4])).toEqual([5, 0]);
  });
});

it("groups by file and keeps the closest first", () => {
  const at = (file: string, startLine: number) => ({
    fileId: file as Id<"files">,
    path: `${file}.ts`,
    startLine,
  });
  const groups = groupByFile([at("b", 9), at("a", 1), at("b", 2)]);
  expect(
    groups.map(({ path, results }) => [path, results.map((r) => r.startLine)]),
  ).toEqual([
    ["b.ts", [9, 2]],
    ["a.ts", [1]],
  ]);
});
