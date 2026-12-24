import { describe, expect, it } from "vitest";

import {
  describeFind,
  findInPieces,
  stepMatch,
  type FindState,
} from "./find-text";

/** The matched text, put together again from the pieces. */
const matched = (pieces: (string | null)[], query: string) =>
  findInPieces(pieces, query).map(({ start, end }) =>
    pieces
      .slice(start[0], end[0] + 1)
      .map((piece, index, all) =>
        (piece ?? "").slice(
          index === 0 ? start[1] : 0,
          index === all.length - 1 ? end[1] : undefined,
        ),
      )
      .join("|"),
  );

describe("findInPieces", () => {
  it("finds every match, whatever the case", () => {
    expect(matched(["Login and login"], "LOGIN")).toEqual(["Login", "login"]);
  });

  it("runs through inline markup", () => {
    expect(matched(["the ", "log", "in page"], "login")).toEqual(["log|in"]);
  });

  it("stops at the edge of a block", () => {
    expect(matched(["log", null, "in"], "login")).toEqual([]);
    expect(matched(["log", null, "in"], "log in")).toEqual([]);
  });

  it("treats any run of white space as a space", () => {
    expect(matched(["sign\n  in"], "sign in")).toEqual(["sign\n  in"]);
  });

  it("ends in the piece that holds the last character", () => {
    expect(findInPieces(["log", "in"], "log")).toEqual([
      { start: [0, 0], end: [0, 3] },
    ]);
  });

  it("skips empty pieces", () => {
    expect(findInPieces(["", null, "", "abc"], "bc")).toEqual([
      { start: [3, 1], end: [3, 3] },
    ]);
  });

  it("takes the query as plain text", () => {
    expect(matched(["a.b axb (c) [d]-e/f"], "a.b")).toEqual(["a.b"]);
    expect(matched(["a.b axb (c) [d]-e/f"], "(c) [d]-e/f")).toHaveLength(1);
  });

  it("keeps positions right after letters that change length", () => {
    expect(matched(["İİ login"], "login")).toEqual(["login"]);
  });

  it("finds nothing for an empty query", () => {
    expect(findInPieces(["abc"], "  ")).toEqual([]);
  });
});

describe("stepMatch", () => {
  it("goes round at both ends", () => {
    expect(stepMatch(2, 3, 1)).toBe(0);
    expect(stepMatch(0, 3, -1)).toBe(2);
    expect(stepMatch(-1, 3, -1)).toBe(2);
    expect(stepMatch(-1, 0, 1)).toBe(-1);
  });
});

describe("describeFind", () => {
  const state = (fields: Partial<FindState>) =>
    describeFind({
      query: "login",
      count: 0,
      current: -1,
      counted: true,
      complete: true,
      ...fields,
    });

  it("counts from one", () => {
    expect(state({ count: 12, current: 2 })).toEqual({
      count: "3 of 12",
      note: null,
    });
  });

  it("says a count may grow while messages load", () => {
    expect(state({ count: 12, current: 2, complete: false })).toEqual({
      count: "3 of 12+",
      note: "Loading earlier messages…",
    });
  });

  it("only says nothing matches once all was searched", () => {
    expect(state({ complete: false }).count).toBe("");
    expect(state({ complete: false }).note).toMatch(/Loading earlier/);
    expect(state({ counted: false }).count).toBe("");
    expect(state({}).count).toBe("No matches");
  });

  it("says nothing without a query", () => {
    expect(state({ query: " " })).toEqual({ count: "", note: null });
  });
});
