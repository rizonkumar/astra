import { describe, expect, it } from "vitest";

import { csvLine, cutCell, isCut, rowAsJson } from "./table-text";
import type { DatabaseColumn } from "./types";

const columns = (types: string[]): DatabaseColumn[] =>
  types.map((type, index) => ({
    name: `c${index}`,
    type,
    nullable: true,
    default: null,
    primaryKey: false,
    references: null,
  }));

describe("a row as CSV", () => {
  it("quotes only what needs it, and tells null from empty text", () => {
    expect(csvLine(["a", null, "", ' b"', "x,y", "1\n2"])).toBe(
      'a,,""," b""","x,y","1\n2"\r\n',
    );
  });
});

describe("a row as JSON", () => {
  it("has the values' own types, and never changes a number", () => {
    const types = ["integer", "boolean", "jsonb", "bigint", "numeric(9,2)"];
    const row = ["7", "false", '{"a":[1]}', "9007199254740993", "1.50"];
    expect(
      JSON.parse(
        rowAsJson(columns([...types, "text", "integer[]"]), [
          ...row,
          null,
          "{1}",
        ]),
      ),
    ).toEqual({
      c0: 7,
      c1: false,
      c2: { a: [1] },
      c3: "9007199254740993",
      c4: "1.50",
      c5: null,
      c6: "{1}",
    });
  });
});

it("knows a listed value that was cut", () => {
  expect(isCut(cutCell("x".repeat(501), 500))).toBe(true);
  expect(isCut("x".repeat(500))).toBe(false);
  expect(isCut("short…")).toBe(false);
  expect(isCut(null)).toBe(false);
});
