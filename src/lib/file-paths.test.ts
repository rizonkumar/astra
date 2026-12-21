import { describe, expect, it } from "vitest";

import { buildPaths, resolvePath } from "./file-paths";

const node = (_id: string, name: string, parentId?: string) => ({
  _id,
  name,
  parentId,
});

describe("buildPaths", () => {
  it("joins names from the root", () => {
    const paths = buildPaths([
      node("a", "src"),
      node("b", "app", "a"),
      node("c", "page.tsx", "b"),
      node("d", "README.md"),
    ]);
    expect(paths.get("c")).toBe("src/app/page.tsx");
    expect(paths.get("d")).toBe("README.md");
  });

  it("leaves out orphans", () => {
    const paths = buildPaths([node("a", "x.ts", "gone"), node("b", "y.ts")]);
    expect(paths.has("a")).toBe(false);
    expect(paths.get("b")).toBe("y.ts");
  });

  it("leaves out entries in a parent cycle instead of looping", () => {
    const paths = buildPaths([node("a", "one", "b"), node("b", "two", "a")]);
    expect(paths.size).toBe(0);
  });

  it("handles a node that is its own parent", () => {
    expect(buildPaths([node("a", "loop", "a")]).size).toBe(0);
  });
});

describe("resolvePath", () => {
  it("returns null for a broken chain", () => {
    const byId = new Map([["a", node("a", "x", "missing")]]);
    expect(resolvePath(node("a", "x", "missing"), byId)).toBeNull();
  });
});
