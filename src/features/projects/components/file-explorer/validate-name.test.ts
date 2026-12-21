import { describe, expect, it } from "vitest";

import { validateName } from "./validate-name";

describe("validateName", () => {
  it("accepts an ordinary name", () => {
    expect(validateName("index.ts", ["a.ts"])).toBeNull();
  });

  it("rejects slashes, dots and control characters", () => {
    expect(validateName("a/b", [])).toMatch(/slashes/);
    expect(validateName("a\\b", [])).toMatch(/slashes/);
    expect(validateName("..", [])).toMatch(/valid/);
    expect(validateName("a\u0007b", [])).toMatch(/control/);
  });

  it("rejects trailing dots", () => {
    expect(validateName("file.", [])).toMatch(/dot/);
  });

  it("rejects clashes regardless of case", () => {
    expect(validateName("readme.md", ["README.md"])).toMatch(/already exists/);
    expect(validateName("README.md", ["README.md"])).toMatch(/already exists/);
  });
});
