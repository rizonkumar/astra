import { describe, expect, it } from "vitest";

import { pathOf, safeSegment, uniquePath } from "./export-projects";

type Node = { _id: string; name: string; parentId?: string };
const byId = (nodes: Node[]) =>
  new Map(nodes.map((node) => [node._id, node])) as Parameters<
    typeof pathOf
  >[1];

describe("safeSegment", () => {
  it("replaces separators and control characters", () => {
    expect(safeSegment("a/b\\c\u0000d")).toBe("a-b-c-d");
  });

  it("never returns . or ..", () => {
    expect(safeSegment("..")).toBe("untitled");
    expect(safeSegment(".")).toBe("untitled");
    expect(safeSegment("...")).toBe("untitled");
  });

  it("drops trailing dots and spaces", () => {
    expect(safeSegment("notes. . ")).toBe("notes");
  });

  it("prefixes Windows reserved names", () => {
    expect(safeSegment("CON")).toBe("_CON");
    expect(safeSegment("nul.txt")).toBe("_nul.txt");
    expect(safeSegment("console")).toBe("console");
  });

  it("uses the fallback for empty names", () => {
    expect(safeSegment("   ", "project")).toBe("project");
  });
});

describe("pathOf", () => {
  it("joins the folder chain", () => {
    const nodes: Node[] = [
      { _id: "1", name: "src" },
      { _id: "2", name: "ui", parentId: "1" },
      { _id: "3", name: "button.tsx", parentId: "2" },
    ];
    expect(pathOf(nodes[2] as never, byId(nodes))).toBe("src/ui/button.tsx");
  });

  it("sanitizes hostile names", () => {
    const nodes: Node[] = [
      { _id: "1", name: ".." },
      { _id: "2", name: "../../etc/passwd", parentId: "1" },
    ];
    const path = pathOf(nodes[1] as never, byId(nodes));
    expect(path.split("/")).not.toContain("..");
    expect(path.startsWith("/")).toBe(false);
  });

  it("stops on a parent cycle instead of hanging", () => {
    const nodes: Node[] = [
      { _id: "1", name: "a", parentId: "2" },
      { _id: "2", name: "b", parentId: "1" },
    ];
    expect(pathOf(nodes[0] as never, byId(nodes))).toBe("b/a");
  });
});

describe("uniquePath", () => {
  it("numbers duplicates before the extension, ignoring case", () => {
    const used = new Set<string>();
    expect(uniquePath("a/x.ts", used)).toBe("a/x.ts");
    expect(uniquePath("a/X.ts", used)).toBe("a/X (2).ts");
    expect(uniquePath("a/x.ts", used)).toBe("a/x (3).ts");
  });

  it("handles names with no extension", () => {
    const used = new Set<string>();
    uniquePath("Makefile", used);
    expect(uniquePath("Makefile", used)).toBe("Makefile (2)");
  });
});
