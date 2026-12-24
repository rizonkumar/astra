import { expect, it } from "vitest";

import { closenessOf, isMatch, unrelatedScore } from "./closeness";

const cosine = (a: number[], b: number[]) => {
  const dot = (x: number[], y: number[]) =>
    x.reduce((sum, value, index) => sum + value * y[index], 0);
  return dot(a, b) / Math.sqrt(dot(a, a) * dot(b, b));
};

/**
 * Made-up vectors: four directions of meaning, and one that everything the
 * model makes has in common, which is what lifts all of its scores.
 */
const model = (common: number) => (meaning: number[]) => [common, ...meaning];

it.each([
  ["spreads its scores wide", 0.3],
  ["scores everything high", 2],
])("finds the same matches with a model that %s", (_, common) => {
  const embed = model(common);
  const pay = embed([1, 0.1, 0, 0]);
  const mail = embed([0.1, 1, 0, 0]);
  const best = (question: number[]) =>
    Math.max(cosine(question, pay), cosine(question, mail));
  const unrelated = unrelatedScore(
    [
      [0, 0, 1, 0.2],
      [0, 0, 0.8, 0.5],
      [0.1, 0, 1, 0],
    ].map((meaning) => best(embed(meaning))),
  )!;
  const matches = (meaning: number[], code: number[]) =>
    isMatch({
      closeness: closenessOf(cosine(embed(meaning), code), unrelated),
    });
  expect(matches([0.9, 0.2, 0.3, 0], pay)).toBe(true);
  // About something else: its best result isn't a match either.
  expect(matches([0, 0.05, 0.1, 1], pay)).toBe(false);
  expect(matches([0, 0.05, 0.1, 1], mail)).toBe(false);
});

it("isn't thrown off by a project about one of the unrelated subjects", () => {
  expect(unrelatedScore([0.2, 0.9, 0.18, 0.21, 0.19])).toBe(0.2);
  expect(unrelatedScore([])).toBeNull();
});

it("doesn't judge what wasn't measured", () => {
  expect(isMatch({ closeness: null })).toBe(true);
  expect(isMatch({})).toBe(true);
  expect(closenessOf(1, 1)).toBe(0);
});
