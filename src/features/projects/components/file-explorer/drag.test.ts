import { describe, expect, it } from "vitest";

import type { Id } from "../../../../../convex/_generated/dataModel";
import { canDropOn, type DraggedEntry } from "./drag";

const id = (value: string) => value as Id<"files">;

const folder: DraggedEntry = {
  id: id("lib"),
  path: "src/lib",
  parentId: id("src"),
  type: "folder",
};

describe("canDropOn", () => {
  it("rejects a folder dropped on itself", () => {
    expect(canDropOn(folder, id("lib"), "src/lib")).toBe(false);
  });

  it("rejects a folder dropped into its own subtree", () => {
    expect(canDropOn(folder, id("deep"), "src/lib/utils/deep")).toBe(false);
  });

  it("allows a sibling folder that only shares a name prefix", () => {
    expect(canDropOn(folder, id("lib2"), "src/lib2")).toBe(true);
  });

  it("rejects a drop into the folder it is already in", () => {
    expect(canDropOn(folder, id("src"), "src")).toBe(false);
  });

  it("allows moving to the root or another folder", () => {
    expect(canDropOn(folder, undefined, "")).toBe(true);
    expect(canDropOn(folder, id("app"), "app")).toBe(true);
  });

  it("lets a file go into any other folder", () => {
    const file: DraggedEntry = {
      id: id("f"),
      path: "src/a.ts",
      parentId: id("src"),
      type: "file",
    };
    expect(canDropOn(file, id("app"), "app")).toBe(true);
    expect(canDropOn(file, id("src"), "src")).toBe(false);
  });
});
