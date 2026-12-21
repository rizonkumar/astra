import { describe, expect, it } from "vitest";

import { formatContextTokens } from "./format-context";

describe("formatContextTokens", () => {
  it("reads whole 1024s as K", () => {
    expect(formatContextTokens(131_072)).toBe("128K");
  });
  it("reads round thousands as K", () => {
    expect(formatContextTokens(400_000)).toBe("400K");
  });
  it("switches to M from a million", () => {
    expect(formatContextTokens(1_000_000)).toBe("1M");
    expect(formatContextTokens(1_048_576)).toBe("1M");
  });
});
