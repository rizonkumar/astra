import { describe, expect, it } from "vitest";

import { cleanModelCode } from "@/lib/ai/prompts";

describe("cleanModelCode", () => {
  it("keeps plain code as is", () => {
    expect(cleanModelCode("count + 1);")).toBe("count + 1);");
  });

  it("strips a code fence", () => {
    expect(cleanModelCode("```ts\nconst a = 1;\n```")).toBe("const a = 1;");
  });

  it("cuts at a leaked closing tag", () => {
    expect(cleanModelCode("return a + b;\n</after_cursor>")).toBe(
      "return a + b;",
    );
  });

  it("cuts at a leaked next section", () => {
    expect(cleanModelCode("x = 1;\n<next_lines>\nfoo()")).toBe("x = 1;");
  });

  it("unwraps a leading section tag", () => {
    expect(
      cleanModelCode("<selected_code>\nconst b = 2;\n</selected_code>"),
    ).toBe("const b = 2;");
  });

  it("returns empty when the model only echoed a tag", () => {
    expect(cleanModelCode("</after_cursor>")).toBe("");
  });

  it("leaves JSX and HTML tags alone", () => {
    expect(cleanModelCode("<div>{count}</div>")).toBe("<div>{count}</div>");
  });
});
