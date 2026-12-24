import { describe, expect, it } from "vitest";

import { branchFileKey } from "@/features/branches/store/use-editor-branch";

import type { Id } from "../../../../convex/_generated/dataModel";
import { projectFiles, withBranch } from "./project-files";

const id = (name: string) => name as Id<"files">;
const branchId = "b1" as Id<"branches">;

describe("projectFiles", () => {
  it("keeps code with \\n line breaks and leaves out the rest", () => {
    const files = projectFiles([
      { id: id("1"), path: "src/a.ts", content: "a\r\nb" },
      { id: id("2"), path: "photo.png", content: "x" },
      { id: id("3"), path: "src/big.ts", content: "x".repeat(500_001) },
      { id: id("4"), path: "src/stored.ts" },
    ]);
    expect([...files]).toEqual([["src/a.ts", { id: "1", text: "a\nb" }]]);
  });
});

describe("withBranch", () => {
  it("lays a branch's files over main's", () => {
    const main = projectFiles([
      { id: id("1"), path: "a.ts", content: "main a" },
      { id: id("2"), path: "b.ts", content: "main b" },
      { id: id("3"), path: "c.ts", content: "main c" },
    ]);
    const paths = new Map([
      [id("1"), "a.ts"],
      [id("2"), "b.ts"],
      [id("3"), "c.ts"],
    ]);
    const files = withBranch(main, paths, branchId, [
      { path: "a.ts", kind: "file", content: "branch a" },
      { path: "b.ts", kind: "deleted", content: undefined },
      { path: "new.ts", kind: "file", content: "new" },
    ]);
    expect(Object.fromEntries(files)).toEqual({
      "a.ts": { id: "1", text: "branch a" },
      "c.ts": { id: "3", text: "main c" },
      "new.ts": { id: branchFileKey(branchId, "new.ts"), text: "new" },
    });
    expect(main.get("a.ts")?.text).toBe("main a");
  });
});
