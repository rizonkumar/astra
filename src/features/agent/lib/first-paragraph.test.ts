import { describe, expect, it } from "vitest";

import { firstParagraph } from "./first-paragraph";

describe("firstParagraph", () => {
  it("takes the first text and drops its Markdown", () => {
    expect(
      firstParagraph(
        "```ts\nconst a = 1;\n```\n\n## Done\nI **renamed** `a_b` in [a.ts](/a.ts).\n\nMore.",
      ),
    ).toBe("Done\nI renamed ab in a.ts.");
    expect(firstParagraph("")).toBe("");
  });

  it("writes a formula as plain text", () => {
    expect(firstParagraph("It sorts in $O(n \\log n)$, not $O(n^2)$.")).toBe(
      "It sorts in O(n log n), not O(n^2).",
    );
    expect(firstParagraph("So $x_{1} \\le \\frac{a}{b}$ holds.")).toBe(
      "So x_1 ≤ a/b holds.",
    );
    expect(firstParagraph("It costs $5 to $10.")).toBe("It costs $5 to $10.");
  });
});
