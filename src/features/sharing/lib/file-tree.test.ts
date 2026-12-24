import { describe, expect, it } from "vitest";

import {
  groupByParent,
  parentsOf,
  pickInitialFile,
  type SharedEntry,
} from "./file-tree";

const entry = (
  id: string,
  name: string,
  type: "file" | "folder" = "file",
  parentId: string | null = null,
) => ({ _id: id, parentId, name, type, binary: false }) as SharedEntry;

describe("shared file tree", () => {
  it("opens a README first, whatever its ending", () => {
    for (const name of ["README.md", "readme.markdown", "README"]) {
      const entries = [entry("a", "a.ts"), entry("r", name)];
      expect(pickInitialFile(groupByParent(entries))).toBe("r");
    }
  });

  it("lists the folders around a file", () => {
    const entries = [
      entry("docs", "docs", "folder"),
      entry("api", "api", "folder", "docs"),
      entry("f", "guide.md", "file", "api"),
    ];
    const byId = new Map(entries.map((item) => [item._id, item]));
    expect(parentsOf(entries[2], byId)).toEqual(["api", "docs"]);
  });
});
