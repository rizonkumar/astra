import { describe, expect, it } from "vitest";

import { indentForCursor } from "./insert-code";

describe("indentForCursor", () => {
  it("indents the later lines like the cursor's line", () => {
    expect(indentForCursor("if (a) {\n  b();\n\n}\n", "    ")).toBe(
      "if (a) {\n      b();\n\n    }",
    );
  });

  it("leaves code after other text on the line as it is", () => {
    expect(indentForCursor("a,\r\n  b\n", "  call(")).toBe("a,\n  b");
  });
});
