import { describe, expect, it } from "vitest";

import {
  convertLineEndings,
  detectLineEnding,
  restoreLineEndings,
  splitRawLines,
} from "@/lib/line-endings";
import { locateHunks, runHunks, undoInText } from "@/lib/review";

const MIXED = "a\r\nb\nc\r\nd\n";

describe("detectLineEnding", () => {
  it("tells LF, CRLF and mixed files apart", () => {
    expect(detectLineEnding("a\nb\n")).toBe("LF");
    expect(detectLineEnding("a\r\nb\r\n")).toBe("CRLF");
    expect(detectLineEnding(MIXED)).toBe("Mixed");
  });

  it("has no answer for a text without a line break", () => {
    expect(detectLineEnding("")).toBeNull();
    expect(detectLineEnding("one line")).toBeNull();
  });
});

describe("convertLineEndings", () => {
  it("turns every break into the one asked for", () => {
    expect(convertLineEndings(MIXED, "LF")).toBe("a\nb\nc\nd\n");
    expect(convertLineEndings(MIXED, "CRLF")).toBe("a\r\nb\r\nc\r\nd\r\n");
  });
});

describe("splitRawLines", () => {
  it("keeps each line's own ending", () => {
    expect(splitRawLines("a\r\nb\nc")).toEqual([
      { text: "a", eol: "\r\n" },
      { text: "b", eol: "\n" },
      { text: "c", eol: "" },
    ]);
  });
});

describe("restoreLineEndings", () => {
  it("returns LF text untouched when nothing used CRLF", () => {
    expect(restoreLineEndings("a\nb\n", "a\nB\n")).toBe("a\nB\n");
  });

  it("keeps each unchanged line's ending in a mixed file", () => {
    expect(restoreLineEndings(MIXED, "a\nb\nc\nd\n")).toBe(MIXED);
  });

  it("gives a changed line the ending of the line it replaced", () => {
    expect(restoreLineEndings(MIXED, "a\nB\nc\nd\n")).toBe(
      "a\r\nB\r\nc\r\nd\n",
    );
  });

  it("gives a new line the ending of the line above it", () => {
    expect(restoreLineEndings(MIXED, "a\nnew\nb\nc\nd\n")).toBe(
      "a\r\nnew\r\nb\nc\r\nd\n",
    );
  });

  it("puts a line back with the ending it had in the source", () => {
    const source = "a\r\nb\nc\r\nd\n";
    // `b` was deleted; bringing it back restores its LF.
    expect(restoreLineEndings("a\r\nc\r\nd\n", "a\nb\nc\nd\n", source)).toBe(
      MIXED,
    );
  });

  it("never ends the last line with a break it didn't have", () => {
    expect(restoreLineEndings("a\r\nb", "a\nb\nc")).toBe("a\r\nb\r\nc");
    expect(restoreLineEndings("a\r\nb\n", "a\nb")).toBe("a\r\nb");
  });

  it("accepts CRLF in the new text too", () => {
    expect(restoreLineEndings(MIXED, "a\r\nb\r\nc\r\nd\r\n")).toBe(MIXED);
  });
});

describe("undoing a hunk in a mixed file", () => {
  it("keeps every other line's own ending", () => {
    const before = "one\r\ntwo\nthree\r\nfour\n";
    const final = "one\r\nTWO\nthree\r\nFOUR\n";
    const [first] = locateHunks(runHunks(before, final), final, final, []);
    expect(undoInText(final, first, before)).toBe(
      "one\r\ntwo\nthree\r\nFOUR\n",
    );
  });
});

describe("a closed review", () => {
  it("sees an undone hunk as the agent's change again once ⌘Z brings it back", () => {
    const before = "a\nb\nc\n";
    const final = "a\nB\nc\n";
    const hunks = runHunks(before, final);
    expect(locateHunks(hunks, final, before, [])[0].state).toBe("undone");
    expect(locateHunks(hunks, final, final, [])[0].state).toBe("pending");
    // Typing over the undone lines is the user's edit, not the agent's.
    expect(locateHunks(hunks, final, "a\nb!\nc\n", [])[0].state).toBe("edited");
  });
});
