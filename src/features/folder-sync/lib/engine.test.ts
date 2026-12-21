import { describe, expect, it } from "vitest";

import type { Doc } from "../../../../convex/_generated/dataModel";
import { isSafePath } from "./disk";
import { toFlintMap } from "./engine";
import { textKey } from "./hash";

const doc = (
  id: string,
  name: string,
  type: "file" | "folder",
  parentId?: string,
  content = "",
  updatedAt = 1,
) =>
  ({
    _id: id,
    name,
    type,
    parentId,
    content,
    updatedAt,
  }) as unknown as Doc<"files">;

describe("toFlintMap", () => {
  it("keys files by path and leaves out orphans and cycles", () => {
    const map = toFlintMap([
      doc("d", "src", "folder"),
      doc("f", "a.ts", "file", "d", "hi"),
      doc("o", "lost.ts", "file", "gone"),
      doc("c1", "x", "folder", "c2"),
      doc("c2", "y", "folder", "c1"),
      doc("c3", "z.ts", "file", "c1"),
    ]);
    expect([...map.keys()]).toEqual(["src/a.ts"]);
    expect(map.get("src/a.ts")?.key).toBe(textKey("hi"));
  });

  it("leaves out files whose path sync must not touch", () => {
    const map = toFlintMap([
      doc("d", "..", "folder"),
      doc("f", "evil.ts", "file", "d"),
      doc("g", "ok.ts", "file"),
    ]);
    expect([...map.keys()]).toEqual(["ok.ts"]);
  });

  it("reuses a cached key while the file is unchanged", () => {
    const cache = new Map();
    toFlintMap([doc("f", "a.ts", "file", undefined, "one", 1)], cache);
    // Same updatedAt but different content: only a cache hit keeps the old key.
    const same = toFlintMap(
      [doc("f", "a.ts", "file", undefined, "two", 1)],
      cache,
    );
    expect(same.get("a.ts")?.key).toBe(textKey("one"));
    const changed = toFlintMap(
      [doc("f", "a.ts", "file", undefined, "two", 2)],
      cache,
    );
    expect(changed.get("a.ts")?.key).toBe(textKey("two"));
  });

  it("drops cache entries for deleted files", () => {
    const cache = new Map();
    toFlintMap([doc("f", "a.ts", "file")], cache);
    toFlintMap([], cache);
    expect(cache.size).toBe(0);
  });
});

describe("isSafePath", () => {
  it("accepts nested relative paths", () => {
    expect(isSafePath("src/a.ts")).toBe(true);
  });

  it("rejects empty, dot, backslash and NUL segments", () => {
    for (const path of ["", "a//b", "./a", "a/../b", "..", "a\\b", "a\0b"]) {
      expect(isSafePath(path)).toBe(false);
    }
  });
});
