import { describe, expect, it } from "vitest";

import type { Id } from "../../../../../convex/_generated/dataModel";
import { filterTree, nextMatch, wayTo, type TreeItem } from "./filter";

const id = (path: string) => path as Id<"files">;

/** Files at `paths` with their folders; ids are the paths. */
const project = (...paths: string[]) => {
  const items = new Map<string, TreeItem>();
  for (const path of paths) {
    const parts = path.split("/");
    parts.forEach((name, index) => {
      const at = parts.slice(0, index + 1).join("/");
      items.set(at, {
        _id: id(at),
        name,
        type: index === parts.length - 1 ? "file" : "folder",
        parentId: index === 0 ? undefined : id(parts.slice(0, index).join("/")),
      });
    });
  }
  return [...items.values()];
};

const shown = (filter: ReturnType<typeof filterTree>) => {
  const rows: string[] = [];
  const walk = (parentId: Id<"files"> | undefined) => {
    for (const item of filter.children.get(parentId) ?? []) {
      rows.push(item._id);
      walk(item._id);
    }
  };
  walk(undefined);
  return rows;
};

const entries = project(
  "src/lib/button.ts",
  "src/app/Button.tsx",
  "src/app/page.tsx",
  "docs/buttons/readme.md",
  "readme.md",
);

describe("filterTree", () => {
  it("shows matches in their folders, folders first", () => {
    const filter = filterTree(entries, "BUTTON");
    expect(shown(filter)).toEqual([
      "docs",
      "docs/buttons",
      "src",
      "src/app",
      "src/app/Button.tsx",
      "src/lib",
      "src/lib/button.ts",
    ]);
    expect(filter.matches.map(({ _id }) => _id)).toEqual([
      "docs/buttons",
      "src/app/Button.tsx",
      "src/lib/button.ts",
    ]);
    expect(filter.total).toBe(3);
    // A folder with nothing that matches inside stays closed.
    expect([...filter.open].sort()).toEqual([
      "docs",
      "src",
      "src/app",
      "src/lib",
    ]);
  });

  it("marks the matching part, and nothing in the folders around it", () => {
    const { ranges } = filterTree(entries, "tto");
    expect(ranges.get(id("src/lib/button.ts"))).toEqual([2, 5]);
    expect(ranges.has(id("src/lib"))).toBe(false);
    // "İ" is two characters in lower case.
    expect(filterTree(project("İa.ts"), "a").ranges.get(id("İa.ts"))).toEqual([
      0, 0,
    ]);
  });

  it("stops at the limit, in the tree's order, without empty folders", () => {
    const many = project(
      ...Array.from({ length: 30 }, (_, n) => `d${n}/x${n}.ts`),
    );
    const filter = filterTree(many, "x", 2);
    expect(shown(filter)).toEqual(["d0", "d0/x0.ts", "d1", "d1/x1.ts"]);
    expect(filter.total).toBe(30);
  });

  it("waits for folders that haven't loaded and survives a loop", () => {
    const part = entries.filter(({ _id }) => _id !== "src/lib");
    expect(shown(filterTree(part, "button.ts"))).toEqual([
      "src",
      "src/app",
      "src/app/Button.tsx",
    ]);
    const loop: TreeItem[] = [
      { _id: id("a"), name: "a", type: "folder", parentId: id("b") },
      { _id: id("b"), name: "b", type: "folder", parentId: id("a") },
    ];
    expect(filterTree(loop, "a").total).toBe(0);
    expect(wayTo(loop, id("a"))).toEqual(["b", "a"]);
  });

  it("knows the names that don't match, for a rename", () => {
    expect(filterTree(entries, "button").namesIn(id("src/app"))).toEqual([
      "Button.tsx",
      "page.tsx",
    ]);
  });

  it("handles a large project quickly", () => {
    const large = project(
      ...Array.from({ length: 20_000 }, (_, n) => `d${n % 300}/f${n}.ts`),
    );
    const start = performance.now();
    expect(filterTree(large, "f").matches).toHaveLength(200);
    expect(performance.now() - start).toBeLessThan(1_000);
  });
});

describe("nextMatch", () => {
  const { matches } = filterTree(entries, "button");
  const from = (at: string | null, step: 1 | -1) =>
    nextMatch(matches, at === null ? null : id(at), step)?._id;

  it("steps over the matches and stays inside the list", () => {
    expect(from(null, 1)).toBe("docs/buttons");
    expect(from("docs/buttons", 1)).toBe("src/app/Button.tsx");
    expect(from("docs/buttons", -1)).toBe("docs/buttons");
    expect(from("src/lib/button.ts", 1)).toBe("src/lib/button.ts");
    expect(nextMatch([], null, 1)).toBeUndefined();
  });
});

it("leads the way to a folder", () => {
  expect(wayTo(entries, id("src/app"))).toEqual(["src", "src/app"]);
  expect(wayTo(entries, undefined)).toEqual([]);
});
