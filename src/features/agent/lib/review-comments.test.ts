import { describe, expect, it, vi } from "vitest";

import {
  keepEscapeForComment,
  placeOf,
  fittingComments,
  reviewPrompt,
  type ReviewComment,
} from "./review-comments";

const comment = (over: Partial<ReviewComment>): ReviewComment => ({
  id: "1",
  path: "src/a.ts",
  side: "new",
  line: 3,
  code: "  const a = 1;",
  text: "Use the helper",
  ...over,
});

describe("placeOf", () => {
  it("counts removed lines on the old side only", () => {
    expect(placeOf({ type: "del", text: "", oldNo: 4 })).toEqual({
      side: "old",
      line: 4,
    });
    expect(placeOf({ type: "context", text: "", oldNo: 4, newNo: 6 })).toEqual({
      side: "new",
      line: 6,
    });
  });
});

describe("fittingComments", () => {
  it("keeps what one message can hold and leaves the rest", () => {
    const long = Array.from({ length: 30 }, (_, line) =>
      comment({ line, text: "x".repeat(1_000) }),
    );
    const batch = fittingComments(long);
    expect(batch.length).toBeGreaterThan(10);
    expect(batch.length).toBeLessThan(30);
    expect(reviewPrompt(batch).length).toBeLessThan(20_000);
    expect(fittingComments(long.slice(0, 3))).toHaveLength(3);
  });
});

describe("reviewPrompt", () => {
  it("groups comments by file in line order, with the code they are on", () => {
    const prompt = reviewPrompt([
      comment({ line: 9, text: "And\nthis" }),
      comment({ path: "src/b.ts", side: "old", code: "" }),
      comment({ line: 2 }),
    ]);
    expect(prompt).toContain("3 comments");
    expect(prompt.indexOf("Line 2:")).toBeLessThan(prompt.indexOf("Line 9:"));
    expect(prompt).toContain("- Line 2:\n  `const a = 1;`\n  Use the helper");
    expect(prompt).toContain("  And\n  this");
    expect(prompt).toContain("src/b.ts\n- Line 3 before the change:\n");
  });
});

describe("keepEscapeForComment", () => {
  const press = (inComment: boolean) => {
    const preventDefault = vi.fn();
    const target = { closest: () => (inComment ? {} : null) };
    keepEscapeForComment({
      target: target as unknown as EventTarget,
      preventDefault,
    });
    return preventDefault.mock.calls.length;
  };

  it("holds the dialog open only for Escape inside a comment box", () => {
    expect(press(true)).toBe(1);
    expect(press(false)).toBe(0);
  });
});
