import { beforeEach, describe, expect, it } from "vitest";

import type { Id } from "../../../../convex/_generated/dataModel";
import {
  currentBookmarks,
  getBookmarks,
  onFlushBookmarks,
  readSaved,
  useBookmarksStore,
} from "./use-bookmarks";

const project = "p1" as Id<"projects">;
const branch = (name: string | number) => `b${name}` as Id<"branches">;
const mark = (line: number) => ({ line, lines: ["x"] });
const store = () => useBookmarksStore.getState();

beforeEach(() => useBookmarksStore.setState({ byProject: {} }));

describe("bookmarks store", () => {
  it("keeps main's marks apart from a branch's", () => {
    store().setFile(project, null, "f", [mark(1)]);
    store().setFile(project, branch(1), "f", [mark(5)]);
    expect(getBookmarks(store(), project, null).f).toEqual([mark(1)]);
    expect(getBookmarks(store(), project, branch(1)).f).toEqual([mark(5)]);
  });

  it("changes nothing when the marks are the same, and leaves nothing empty", () => {
    store().setFile(project, null, "f", [mark(1)]);
    const before = store().byProject;
    store().setFile(project, null, "f", [mark(1)]);
    expect(store().byProject).toBe(before);
    store().setFile(project, null, "f", []);
    expect(store().byProject).toEqual({});
  });

  it("forgets the branches marked longest ago, never main", () => {
    store().setFile(project, null, "f", [mark(1)]);
    for (let index = 0; index < 25; index++) {
      store().setFile(project, branch(index), "f", [mark(1)]);
    }
    const copies = Object.keys(store().byProject[project]);
    expect(copies).toHaveLength(21);
    expect(copies).toContain("main");
    expect(copies).not.toContain("b4");
    expect(copies).toContain("b5");
  });

  it("writes what an editor still holds before reading", () => {
    const stop = onFlushBookmarks(() =>
      store().setFile(project, null, "f", [mark(3)]),
    );
    expect(currentBookmarks(project).f).toEqual([mark(3)]);
    stop();
  });

  it("reads a broken save as far as it can", () => {
    expect(readSaved(null)).toEqual({});
    expect(readSaved({ byProject: [] })).toEqual({});
    expect(
      readSaved({ byProject: { p: { main: { f: [mark(1), 3], g: "x" } } } }),
    ).toEqual({ p: { main: { f: [mark(1)] } } });
  });
});
