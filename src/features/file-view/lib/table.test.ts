import { describe, expect, it } from "vitest";

import {
  columnCount,
  findDelimiter,
  isNumeric,
  nextSort,
  numberOf,
  parseTable,
  sortRows,
} from "./table";

const parse = (text: string, limits?: Parameters<typeof parseTable>[2]) =>
  parseTable(text, ",", limits);

describe("findDelimiter", () => {
  it("finds what splits the lines evenly", () => {
    expect(findDelimiter("a,b\n1,2", "x.csv")).toBe(",");
    expect(findDelimiter("a;b;c\n1,5;2;3\n1,5;2;3", "x.csv")).toBe(";");
    expect(findDelimiter("a\tb\n1\t2", "x.csv")).toBe("\t");
    expect(findDelimiter('"a;b;c",d\n1,2', "x.csv")).toBe(",");
    expect(findDelimiter("one\ntwo", "x.csv")).toBe(",");
    expect(findDelimiter("a,b,c", "x.tsv")).toBe("\t");
  });
});

describe("parseTable", () => {
  it("reads quotes, escaped quotes and line breaks in cells", () => {
    const table = parse('\uFEFFname,note\r\n"Doe, J","said ""hi""\nbye"\r\n');
    expect(table.header).toEqual(["name", "note"]);
    expect(table.rows).toEqual([["Doe, J", 'said "hi"\nbye']]);
    expect(table.openQuote).toBeNull();
  });

  it("keeps empty cells and rows of other lengths, not blank lines", () => {
    const table = parse("a,b,c\n1,,\n\n1\n1,2,3,4\nx,");
    expect(table.rows).toEqual([
      ["1", "", ""],
      ["1"],
      ["1", "2", "3", "4"],
      ["x", ""],
    ]);
    expect(columnCount(table)).toBe(4);
  });

  it("says where a quote is left open", () => {
    const table = parse('a,b\n"x\ny",1\n2,"open\nrest');
    expect(table.openQuote).toBe(4);
    expect(table.rows).toEqual([
      ["x\ny", "1"],
      ["2", "open\nrest"],
    ]);
  });

  it("stops at its limits and says so", () => {
    const limits = { maxRows: 2, maxColumns: 2 };
    const table = parse("a,b,c\n1,2,3\n4,5,6\n7,8,9", limits);
    expect(table).toMatchObject({
      header: ["a", "b"],
      rows: [
        ["1", "2"],
        ["4", "5"],
      ],
      moreRows: true,
      moreColumns: true,
    });
    expect(parse("a\n1\n2\n\n", limits).moreRows).toBe(false);
    expect(parse(`a\n${"x".repeat(400)}`).rows[0][0]).toHaveLength(301);
  });

  it("reads nothing from nothing", () => {
    expect(columnCount(parse(""))).toBe(0);
    expect(columnCount(parse("\n\n"))).toBe(0);
  });
});

describe("sorting", () => {
  it("knows numbers from text", () => {
    expect(numberOf("1,234.5")).toBe(1234.5);
    expect(numberOf(" -3 ")).toBe(-3);
    expect(numberOf("$5")).toBe(5);
    expect(numberOf("12%")).toBe(12);
    expect(numberOf(".5")).toBe(0.5);
    expect(numberOf("1,2")).toBeNull();
    expect(numberOf("2024-01-02")).toBeNull();
    expect(numberOf("v1")).toBeNull();
    expect(isNumeric([["1"], [""], []], 0)).toBe(true);
    expect(isNumeric([["1"], ["x"]], 0)).toBe(false);
    expect(isNumeric([[""]], 0)).toBe(false);
  });

  it("sorts by value both ways, with blanks last", () => {
    const rows = [["10"], [""], ["9"], ["-1"], []];
    expect(sortRows(rows, { column: 0, direction: "ascending" })).toEqual([
      3, 2, 0, 1, 4,
    ]);
    expect(sortRows(rows, { column: 0, direction: "descending" })).toEqual([
      0, 2, 3, 1, 4,
    ]);
    const names = [["b"], ["item10"], ["A"], ["item2"]];
    expect(sortRows(names, { column: 0, direction: "ascending" })).toEqual([
      2, 0, 3, 1,
    ]);
  });

  it("goes up, down and back to the file's order", () => {
    const up = nextSort(null, 1);
    const down = nextSort(up, 1);
    expect(up?.direction).toBe("ascending");
    expect(down?.direction).toBe("descending");
    expect(nextSort(down, 1)).toBeNull();
    expect(nextSort(down, 2)).toEqual({ column: 2, direction: "ascending" });
  });
});
