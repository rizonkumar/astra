import { describe, expect, it } from "vitest";

import {
  dropPlaces,
  movePlaces,
  NO_PLACES,
  stepPlace,
  visitPlace,
  type Place,
} from "./place-history";

const at = (fileId: string, line: number, branchId: string | null = null) =>
  ({ fileId, branchId, line, column: 0 }) satisfies Place;
const visitAll = (...places: Place[]) => places.reduce(visitPlace, NO_PLACES);
const shown = ({ places }: { places: readonly Place[] }) =>
  places.map(({ fileId, line }) => `${fileId}:${line}`);

describe("visitPlace", () => {
  it("keeps one place while the cursor stays near, and a new one for a jump", () => {
    const history = visitAll(at("a", 1), at("a", 6), at("a", 12), at("a", 90));
    expect(shown(history)).toEqual(["a:12", "a:90"]);
    expect(history.index).toBe(1);
    expect(visitPlace(history, at("a", 90))).toBe(history);
  });

  it("tells a branch's copy from main's", () => {
    expect(shown(visitAll(at("a", 1), at("a", 1, "b1")))).toHaveLength(2);
  });

  it("forgets what was ahead once you go somewhere else", () => {
    const history = visitAll(at("a", 1), at("b", 1), at("c", 1));
    const back = { ...history, index: 0 };
    expect(shown(visitPlace(back, at("d", 5)))).toEqual(["a:1", "d:5"]);
    // Standing where it went back to keeps them.
    expect(visitPlace(back, at("a", 2)).places).toHaveLength(3);
  });

  it("keeps the last fifty", () => {
    const history = visitAll(
      ...Array.from({ length: 60 }, (_, n) => at(`f${n}`, 1)),
    );
    expect(history.places).toHaveLength(50);
    expect(history.index).toBe(49);
    expect(history.places[0].fileId).toBe("f10");
  });
});

describe("stepPlace", () => {
  const history = visitAll(at("a", 1), at("b", 1), at("c", 1));

  it("goes back and forward, and stops at either end", () => {
    expect(stepPlace(history, -1)).toBe(1);
    expect(stepPlace(history, 1)).toBeNull();
    expect(stepPlace({ ...history, index: 0 }, -1)).toBeNull();
    expect(stepPlace({ ...history, index: 0 }, 1)).toBe(1);
    expect(stepPlace(NO_PLACES, -1)).toBeNull();
  });

  it("skips what can't be shown", () => {
    expect(stepPlace(history, -1, ({ fileId }) => fileId !== "b")).toBe(0);
  });

  it("skips a place that lies next to the current one by now", () => {
    const jumped = visitAll(at("z", 1), at("a", 1), at("a", 40));
    const joined = movePlaces(jumped, at("a", 1), (line) => Math.min(line, 3));
    expect(stepPlace(joined, -1)).toBe(0);
  });
});

describe("movePlaces and dropPlaces", () => {
  it("moves lines in the edited copy only", () => {
    const history = visitAll(at("a", 20), at("a", 20, "b1"), at("b", 20));
    expect(shown(movePlaces(history, at("a", 1), (line) => line + 2))).toEqual([
      "a:22",
      "a:20",
      "b:20",
    ]);
    expect(movePlaces(history, at("a", 1), (line) => line)).toBe(history);
  });

  it("drops a deleted file and stays at the place before it", () => {
    const history = visitAll(at("a", 1), at("b", 1), at("c", 1), at("b", 50));
    const without = dropPlaces({ ...history, index: 2 }, "b");
    expect(shown(without)).toEqual(["a:1", "c:1"]);
    expect(without.index).toBe(1);
    expect(dropPlaces(visitAll(at("a", 1)), "a")).toEqual(NO_PLACES);
  });
});
