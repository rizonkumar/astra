import { describe, expect, it } from "vitest";

import { fitToCursor } from "./insert-code";

describe("fitToCursor", () => {
  it("indents the later lines like the cursor's line", () => {
    expect(fitToCursor("if (a) {\n  b();\n\n}\n", "    ")).toBe(
      "if (a) {\n      b();\n\n    }",
    );
  });

  it("leaves code after other text on the line as it is", () => {
    expect(fitToCursor("a,\r\n  b\n", "  call(")).toBe("a,\n  b");
  });

  it("moves the line's own text under the code", () => {
    expect(fitToCursor("a();\nb();\n", "  ", "c();")).toBe("a();\n  b();\n  ");
    expect(fitToCursor("a();", "", "<!doctype html>")).toBe("a();\n");
  });
});
