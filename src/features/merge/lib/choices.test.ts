import { describe, expect, it } from "vitest";

import {
  fromFieldText,
  isConflict,
  keyedRegions,
  mergedText,
  pickLines,
  toFieldText,
  type Pick,
} from "./choices";

const BASE = "a\nb\nc\nd\n";
const MINE = "a\nmine\nc\nd\n";
const THEIRS = "a\ntheirs\nc\nD\n";

const settle = (mine: string, theirs: string, pick: Pick) => {
  const regions = keyedRegions(BASE, mine, theirs);
  const choices = Object.fromEntries(
    regions
      .filter(isConflict)
      .map((region) => [region.key, { pick, lines: pickLines(region, pick) }]),
  );
  return mergedText(regions, choices);
};

describe("merging by choice", () => {
  it("waits for every conflict", () => {
    expect(mergedText(keyedRegions(BASE, MINE, THEIRS), {})).toBeNull();
  });

  it("uses the picked lines and keeps the changes that don't clash", () => {
    expect(settle(MINE, THEIRS, "mine")).toBe("a\nmine\nc\nD\n");
    expect(settle(MINE, THEIRS, "theirs")).toBe("a\ntheirs\nc\nD\n");
    expect(settle(MINE, THEIRS, "both")).toBe("a\ntheirs\nmine\nc\nD\n");
  });

  it("needs no choice when nothing clashes", () => {
    expect(
      mergedText(keyedRegions(BASE, "A\nb\nc\nd\n", "a\nb\nc\nD\n"), {}),
    ).toBe("A\nb\nc\nD\n");
  });

  it("keeps a conflict's key when another part of the file changes", () => {
    const key = (theirs: string) =>
      keyedRegions(BASE, MINE, theirs).filter(isConflict)[0].key;
    expect(key(THEIRS)).toBe(key(`new\n${THEIRS}`));
  });

  it("gives two identical conflicts their own keys", () => {
    const keys = keyedRegions("x\n-\nx", "m\n-\nm", "t\n-\nt")
      .filter(isConflict)
      .map((region) => region.key);
    expect(new Set(keys).size).toBe(2);
  });

  it("keeps a file's last line without an ending in a CRLF file", () => {
    const [, region] = keyedRegions("a\r\nb", "a\r\nm", "a\r\nt\r\nu");
    if (!isConflict(region)) throw new Error("expected a conflict");
    expect(fromFieldText(region, "x\ny")).toEqual(["x\r", "y"]);
    expect(pickLines(region, "both")).toEqual(["t\r", "u\r", "m"]);
  });

  it("keeps CRLF line endings through a hand edit", () => {
    const [, region] = keyedRegions("a\r\nb\r\n", "a\r\nm\r\n", "a\r\nt\r\n");
    if (!isConflict(region)) throw new Error("expected a conflict");
    expect(toFieldText(region.mine)).toBe("m");
    expect(fromFieldText(region, "m\nt")).toEqual(["m\r", "t\r"]);
    expect(fromFieldText(region, "")).toEqual([]);
  });
});
