import { expect, it } from "vitest";

import type { BlameLabel } from "../extensions/blame";
import { alignLabels, blameLabels } from "./blame-labels";

const label = (name: string, lines: number): BlameLabel => ({
  lines,
  name,
  when: "1d",
  title: name,
  byAgent: false,
});
const show = (labels: BlameLabel[] | null) =>
  labels?.map(({ name, lines }) => `${name} ${lines}`);

it("names who changed a line", () => {
  const run = { lines: 1, createdAt: 0 };
  const labels = blameLabels(
    [
      { ...run, source: "user", userId: "ann" },
      { ...run, source: "agent", userId: null },
      { ...run, source: "early", userId: null },
      { ...run, source: "user", userId: null },
    ],
    (id) => (id === "ann" ? "Ann" : null),
    3 * 24 * 60 * 60_000,
  );
  expect(labels.map(({ name, when }) => [name, when])).toEqual([
    ["Ann", "3d"],
    ["Agent", "3d"],
    ["Earlier", ""],
    ["Someone", "3d"],
  ]);
});

it("puts unsaved lines in their places", () => {
  const labels = [label("Ann", 2), label("Bo", 1)];
  expect(show(alignLabels(labels, "a\r\nb\r\nc", "a\nb\nc"))).toEqual([
    "Ann 2",
    "Bo 1",
  ]);
  expect(show(alignLabels(labels, "a\nb\nc", "a\nB\nc"))).toEqual([
    "Ann 1",
    "You 1",
    "Bo 1",
  ]);
  expect(alignLabels(labels, "a\nb", "a\nb")).toBeNull();
});
