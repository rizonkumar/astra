import { describe, expect, it } from "vitest";

import type { Doc } from "../../../../convex/_generated/dataModel";
import { buildFileTree, snapshotFiles } from "./file-tree";

const doc = (
  id: string,
  name: string,
  type: "file" | "folder",
  parentId?: string,
  content?: string,
) =>
  ({
    _id: id,
    name,
    type,
    parentId,
    content,
    updatedAt: 1,
  }) as unknown as Doc<"files">;

describe("snapshotFiles", () => {
  it("builds nested paths", () => {
    const snapshot = snapshotFiles([
      doc("a", "src", "folder"),
      doc("b", "index.ts", "file", "a", "x"),
    ]);
    expect([...snapshot.values()].map((e) => e.path)).toEqual([
      "src",
      "src/index.ts",
    ]);
  });

  it("skips orphans and parent cycles instead of looping or guessing a path", () => {
    const snapshot = snapshotFiles([
      doc("o", "orphan.ts", "file", "missing", ""),
      doc("c1", "one", "folder", "c2"),
      doc("c2", "two", "folder", "c1"),
      doc("ok", "ok.ts", "file", undefined, ""),
    ]);
    expect([...snapshot.values()].map((e) => e.path)).toEqual(["ok.ts"]);
  });
});

describe("buildFileTree", () => {
  it("nests files under their folders", () => {
    const tree = buildFileTree(
      snapshotFiles([
        doc("a", "src", "folder"),
        doc("b", "index.ts", "file", "a", "x"),
      ]).values(),
    );
    expect(tree).toEqual({
      src: { directory: { "index.ts": { file: { contents: "x" } } } },
    });
  });
});
