import { describe, expect, it } from "vitest";

import { parseJson, pathOf, valueToCopy, type JsonNode } from "./json";
import {
  cutAround,
  findMatches,
  findTyped,
  levelsOf,
  rowsOf,
  setOpen,
  unfoldedTo,
  type Folds,
} from "./json-rows";

const read = (text: string, max?: number) => {
  const parsed = parseJson(text, max);
  if (!parsed.root) throw new Error(parsed.problem?.message ?? "empty");
  return parsed;
};
const problemOf = (text: string) => parseJson(text).problem;
const at = (root: JsonNode, ...keys: (string | number)[]) =>
  keys.reduce(
    (node, key) => node.children.find((child) => child.key === key)!,
    root,
  );
/** The value as JavaScript has it, to compare with the real parser. */
const plain = (node: JsonNode): unknown => {
  if (node.kind === "array") return node.children.map(plain);
  if (node.kind === "object") {
    return Object.fromEntries(
      node.children.map((child) => [child.key, plain(child)]),
    );
  }
  return node.kind === "string" ? node.text : JSON.parse(node.text);
};

describe("parseJson", () => {
  it("reads what JSON.parse reads", () => {
    const text = String.raw`{"a": [1, -2.5e3, true, null, {}], "b/c": "x\n\u00e9\"", "": [[]], "d": {"e": ""}}`;
    expect(plain(read(text).root)).toEqual(JSON.parse(text));
    expect(plain(read(' "just text" ').root)).toBe("just text");
  });

  it("goes over comments, trailing commas and a byte order mark", () => {
    const { root } = read(
      '\uFEFF// top\n{\r\n  /* two\r\n  lines */\n  "a": [1, 2,], // end\n  "b": 3,\n}\n// last',
    );
    expect(plain(root)).toEqual({ a: [1, 2], b: 3 });
    expect(at(root, "a").line).toBe(5);
    expect(at(root, "b").line).toBe(6);
  });

  it.each([
    ['{\n  "a": 1\n  "b": 2\n}', 3, "a , or } is missing"],
    ['{\n  "a": \n}', 3, "a value is missing before }"],
    ['{\n  "a": [1,\n', 3, "a ] is missing"],
    ['{ "a" 1 }', 1, "a : is missing before 1"],
    ["{ a: 1 }", 1, "a name in double quotes is missing before a"],
    ['{\n\n"a": "open\n}', 3, "no closing quote"],
    ["['a']", 1, "double quotes"],
    ["[01]", 1, "a value is missing before 01"],
    ["{} {}", 1, "nothing may follow"],
    ["[1] /* open", 1, "never closed"],
    ["[,]", 1, "a value is missing before ,"],
    ["[tru]", 1, "a value is missing before tru"],
  ])("says what is wrong and where: %j", (text, line, message) => {
    expect(problemOf(text)).toMatchObject({
      line,
      message: expect.stringContaining(message),
    });
  });

  it("tells an empty file from a broken one", () => {
    expect(parseJson(" \n")).toEqual({ root: null, problem: null });
  });

  it("stops keeping values at the limit, but still counts and checks", () => {
    const { root, isCut, nodes } = read('{"data": [1, 2, 3, 4], "z": 1}', 4);
    expect([isCut, nodes]).toEqual([true, 4]);
    expect(at(root, "data")).toMatchObject({ count: 4 });
    expect(at(root, "data").children).toHaveLength(2);
    expect(root.count).toBe(2);
    expect(parseJson('{"data": [1, 2, 3, 4], "z": }', 3).problem).toBeTruthy();
  });

  it("survives nesting no one would write", () => {
    expect(problemOf("[".repeat(100_000))?.message).toContain("too deep");
  });

  it("tells values with the same name apart", () => {
    const ids = read('{"a": 1, "a": 2, "a~2": 3, "b/c": 4}').root.children.map(
      ({ id }) => id,
    );
    expect(new Set(ids).size).toBe(4);
  });
});

describe("copying", () => {
  const text = `{
  "paths": {
    "@/*": [
      "./src/*" // ours
    ]
  }
}`;
  const { root } = read(text);

  it("gives the path as code has it", () => {
    expect(pathOf(at(root, "paths", "@/*", 0))).toBe('paths["@/*"][0]');
    expect(pathOf(at(root, "paths"))).toBe("paths");
    expect(pathOf(root)).toBe("");
  });

  it("gives a value as written, at the left edge", () => {
    expect(valueToCopy(at(root, "paths", "@/*"), text)).toBe(
      '[\n  "./src/*" // ours\n]',
    );
    expect(valueToCopy(at(root, "paths", "@/*", 0), text)).toBe("./src/*");
    expect(valueToCopy(root, text)).toBe(text);
  });
});

describe("rows", () => {
  const { root } = read(
    '{"name": "flint", "scripts": {"dev": "next dev", "lint": "eslint"}, "files": ["a", {"dev": true}]}',
  );
  const show = (folds: Folds, search = "") =>
    rowsOf(root, folds, findMatches(root, search)).map(({ node }) => node.id);

  it("opens down to a level, but for the ones folded by hand", () => {
    expect(show(unfoldedTo(1))).toEqual(["", "/name", "/scripts", "/files"]);
    expect(show(unfoldedTo(Infinity))).toHaveLength(9);
    const folded = setOpen(
      [at(root, "scripts")],
      false,
      unfoldedTo(Infinity),
      null,
    );
    expect(show(folded)).not.toContain("/scripts/dev");
    expect(show(setOpen([at(root, "scripts")], true, folded, null))).toContain(
      "/scripts/dev",
    );
    expect(levelsOf(root, 6)).toBe(3);
    expect(levelsOf(root, 2)).toBe(2);
  });

  it("keeps the parents of what a filter finds", () => {
    const all = unfoldedTo(Infinity);
    expect(show(all, "DEV")).toEqual([
      "",
      "/scripts",
      "/scripts/dev",
      "/files",
      "/files/1",
      "/files/1/dev",
    ]);
    expect(show(all, "eslint")).toEqual(["", "/scripts", "/scripts/lint"]);
    expect(show(all, "nothing")).toEqual([]);
    const [first] = rowsOf(root, all, findMatches(root, "eslint")).slice(1);
    expect(first).toMatchObject({ position: 1, siblings: 1, isOpen: true });
  });

  it("shows all of a match that is opened", () => {
    const matches = findMatches(root, "scripts");
    const all = unfoldedTo(Infinity);
    expect(show(all, "scripts")).toEqual(["", "/scripts"]);
    const opened = setOpen([at(root, "scripts")], true, all, matches);
    expect(show(opened, "scripts")).toEqual([
      "",
      "/scripts",
      "/scripts/dev",
      "/scripts/lint",
    ]);
  });

  it("finds a row by its first letters", () => {
    const rows = rowsOf(root, unfoldedTo(Infinity), null);
    const typed = (from: number, text: string) =>
      rows[findTyped(rows, from, text)]?.node.id;
    expect(typed(0, "d")).toBe("/scripts/dev");
    expect(typed(3, "d")).toBe("/files/1/dev");
    expect(typed(3, "de")).toBe("/scripts/dev");
    expect(typed(8, "s")).toBe("/scripts");
    expect(typed(0, "a")).toBe("/files/0");
    expect(typed(0, "x")).toBeUndefined();
  });

  it("keeps a match in view when it cuts long text", () => {
    const text = `${"a".repeat(100)}needle${"b".repeat(100)}`;
    const { before, match, after } = cutAround(text, "NEEDLE", 40);
    expect(match).toBe("needle");
    expect(before).toBe(`…${"a".repeat(20)}`);
    expect(after).toBe(`${"b".repeat(14)}…`);
    expect(cutAround("short", "", 40)).toEqual({
      before: "short",
      match: "",
      after: "",
    });
  });
});

it("reads a large file well within a moment", () => {
  const text = JSON.stringify(
    Array.from({ length: 30_000 }, (_, id) => ({ id, name: `Row ${id}` })),
    null,
    2,
  );
  const { root, isCut } = read(text);
  expect(isCut).toBe(true);
  expect(root.count).toBe(30_000);
  expect(rowsOf(root, unfoldedTo(Infinity), null)).toHaveLength(50_000);
});
