import { beforeEach, expect, it } from "vitest";

import type { Id } from "../../../../convex/_generated/dataModel";
import { setFileView, useFileViewStore } from "./use-file-view";

const file = "f" as Id<"files">;
const switched = () => useFileViewStore.getState().switched.has(file);

beforeEach(() => useFileViewStore.setState({ switched: new Set() }));

it("only switches a view that isn't as asked", () => {
  setFileView(file, "a.csv", true);
  expect(switched()).toBe(false);
  setFileView(file, "a.csv", false);
  expect(switched()).toBe(true);
  setFileView(file, "a.csv", false);
  expect(switched()).toBe(true);
  setFileView(file, "a.csv", true);
  expect(switched()).toBe(false);
  setFileView(file, "a.md", true);
  expect(switched()).toBe(true);
});
