import { describe, expect, it } from "vitest";

import { joinDictation } from "./use-voice-input";

describe("joinDictation", () => {
  it.each([
    ["", " add a  button ", "add a button"],
    ["Please", "add it", "Please add it"],
    ["Line\n", "next", "Line\nnext"],
    ["Kept", "  ", "Kept"],
  ])("%j + %j", (typed, spoken, expected) =>
    expect(joinDictation(typed, spoken)).toBe(expected),
  );
});
