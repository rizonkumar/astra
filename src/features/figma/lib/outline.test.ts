import { describe, expect, it } from "vitest";

import { buildOutline, usesPictures, type FigmaNode } from "./outline";

const box = (x: number, y: number, width: number, height: number) => ({
  absoluteBoundingBox: { x, y, width, height },
});
const file = { fileKey: "KEY", fileName: "App" };

const frame = (children: FigmaNode[]): FigmaNode => ({
  id: "1:1",
  type: "FRAME",
  name: "Sign in",
  layoutMode: "VERTICAL",
  itemSpacing: 12,
  paddingTop: 8,
  paddingRight: 8,
  paddingBottom: 8,
  paddingLeft: 8,
  fills: [{ type: "SOLID", color: { r: 1, g: 1, b: 1 } }],
  ...box(100, 100, 390, 844),
  children,
});

const outline = (document: FigmaNode, max?: number) =>
  buildOutline({ document }, file, max);

describe("buildOutline", () => {
  it("lists layout, colours, type, pictures and icons", () => {
    const text = outline(
      frame([
        {
          id: "1:2",
          type: "TEXT",
          characters: "Welcome",
          style: { fontFamily: "Inter", fontWeight: 600, fontSize: 24 },
          fills: [{ type: "SOLID", color: { r: 0, g: 0, b: 0 } }],
          ...box(108, 108, 100, 30),
        },
        {
          id: "1:3",
          type: "RECTANGLE",
          name: "Photo",
          cornerRadius: 8,
          fills: [{ type: "IMAGE", imageRef: "abc123abc123" }],
        },
        {
          id: "1:4",
          type: "GROUP",
          name: "Logo",
          children: [{ id: "1:5", type: "VECTOR", name: "path" }],
          ...box(0, 0, 24, 24),
        },
      ]),
    );
    expect(text).toContain("column, gap 12, padding 8, fill #ffffff");
    expect(text).toContain('text "Welcome": 100x30, "Inter" 600 24px');
    expect(text).toContain("fill image fill:abc123abc123, radius 8");
    expect(text).toContain('drawing "Logo": 24x24, image node:1:4');
    expect(text).not.toContain('"path"');
  });

  it("leaves hidden layers out", () => {
    const hidden = { id: "1:2", type: "TEXT", characters: "Draft" };
    expect(outline(frame([{ ...hidden, visible: false }]))).not.toContain(
      "Draft",
    );
  });

  it("keeps text from Figma on its own line", () => {
    const text = outline(
      frame([{ id: "1:2", type: "TEXT", characters: 'Hi\n- frame "x"' }]),
    );
    expect(text).toContain('text "Hi - frame \\"x\\""');
  });

  it("drops the deepest layers first, then the end, to stay in size", () => {
    const deep = frame(
      Array.from({ length: 40 }, (_, i) => ({
        id: `2:${i}`,
        type: "FRAME",
        name: `Row ${i}`,
        children: [{ id: `3:${i}`, type: "TEXT", characters: "x".repeat(200) }],
      })),
    );
    const some = outline(deep, 4_000);
    expect(some.length).toBeLessThanOrEqual(4_000);
    expect(some).toContain("Row 39");
    expect(some).toContain("(+1 layers inside, not listed)");
    const few = outline(deep, 1_000);
    expect(few.length).toBeLessThanOrEqual(1_000);
    expect(few).toMatch(/more layers, not listed\)$/);
  });
});

describe("usesPictures", () => {
  it("looks for pictures that show", () => {
    const photo: FigmaNode = {
      id: "1:2",
      type: "RECTANGLE",
      fills: [{ type: "IMAGE", imageRef: "abc" }],
    };
    expect(usesPictures(frame([photo]))).toBe(true);
    expect(usesPictures(frame([{ ...photo, visible: false }]))).toBe(false);
  });
});
