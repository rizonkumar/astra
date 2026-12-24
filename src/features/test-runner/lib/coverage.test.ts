import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { Id } from "../../../../convex/_generated/dataModel";
import {
  firstLine,
  formatPercent,
  isOutdated,
  readRanges,
  sortCoverage,
  totalOf,
  type FileCoverage,
} from "./coverage";
import { parseCoverage } from "./parse-coverage";
import { COVERAGE_SCRIPT } from "./coverage-script";
import {
  buildCommand,
  COVERAGE_DIR,
  COVERAGE_PATH,
  COVERAGE_SCRIPT_PATH,
  COVERED_TESTS_PATH,
  detectRunner,
  NODE_REPORTER,
  NODE_REPORTER_PATH,
  REPORT_PATH,
} from "./runners";

const id = (name: string) => name as Id<"files">;
const entry = (path: string, covered: number, total: number) => ({
  path,
  lines: [covered, total],
  branches: [0, 0],
  functions: [1, 2],
  covered: "1-3",
  partial: "",
  missed: "5,7-9",
});
const doc = (path: string, content?: string) =>
  [id(path), { path, updatedAt: 1, content }] as const;

describe("parseCoverage", () => {
  const text = JSON.stringify({
    files: [
      entry("a.ts", 1, 4),
      entry("dist/built.js", 1, 4),
      entry("types.ts", 0, 0),
      entry("a.test.ts", 4, 4),
      entry("moved.ts", 1, 2),
    ],
  });
  const before = new Map([
    doc("a.ts", "one\r\ntwo"),
    doc("types.ts", ""),
    doc("a.test.ts", ""),
    doc("moved.ts", "old"),
  ]);
  const after = new Map(before).set(...doc("moved.ts", "new"));

  it("keeps the project's own code, with the text that was measured", () => {
    const files = parseCoverage(text, before, after)!;
    expect(files.map(({ path }) => path)).toEqual(["a.ts", "moved.ts"]);
    expect(files[0]).toMatchObject({
      text: "one\ntwo",
      lines: { covered: 1, total: 4 },
    });
  });

  it("doesn't claim to know a file that changed during the run", () => {
    const moved = parseCoverage(text, before, after)![1];
    expect(moved.text).toBeNull();
    expect(isOutdated(moved, "new")).toBe(true);
  });

  it("is null for anything that isn't a report", () => {
    expect(parseCoverage("", before, after)).toBeNull();
    expect(parseCoverage('{"files":[{"path":1}]}', before, after)).toBeNull();
  });
});

it("reads line ranges", () => {
  expect(readRanges("1-4,7")).toEqual([
    [1, 4],
    [7, 7],
  ]);
  expect(readRanges("")).toEqual([]);
  expect(firstLine("5,7-9")).toBe(5);
  expect(firstLine("")).toBeNull();
});

it("never rounds up to everything or down to nothing", () => {
  expect(formatPercent({ covered: 999, total: 1000 })).toBe("99%");
  expect(formatPercent({ covered: 1, total: 1000 })).toBe("<1%");
  expect(formatPercent({ covered: 0, total: 5 })).toBe("0%");
  expect(formatPercent({ covered: 0, total: 0 })).toBe("100%");
});

it("sorts by share, then by how much is left", () => {
  const file = (path: string, covered: number, total: number) =>
    ({ path, lines: { covered, total } }) as FileCoverage;
  const files = [
    file("full", 5, 5),
    file("small", 1, 2),
    file("big", 50, 100),
    file("none", 0, 3),
  ];
  const paths = (order: "least" | "most" | "name") =>
    sortCoverage(files, order).map(({ path }) => path);
  expect(paths("least")).toEqual(["none", "big", "small", "full"]);
  expect(paths("most")).toEqual(["full", "big", "small", "none"]);
  expect(paths("name")).toEqual(["big", "full", "none", "small"]);
  expect(totalOf(files, "lines")).toEqual({ covered: 56, total: 110 });
});

describe("in the container", () => {
  let dir: string;
  const write = (path: string, text: string) =>
    writeFileSync(join(dir, path), text);
  const read = (path: string) =>
    JSON.parse(readFileSync(join(dir, path), "utf8"));

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "flint-coverage-"));
    mkdirSync(join(dir, COVERAGE_DIR), { recursive: true });
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("boils an Istanbul report down to lines", () => {
    const at = (line: number) => ({ start: { line }, end: { line } });
    // The script sees its folder by its real path.
    const root = execFileSync("node", ["-p", "process.cwd()"], { cwd: dir })
      .toString()
      .trim();
    const file = (path: string) => ({
      path,
      statementMap: { 0: at(1), 1: at(2), 2: at(3), 3: at(3), 4: at(5) },
      s: { 0: 1, 1: 2, 2: 1, 3: 0, 4: 0 },
      branchMap: { 0: { loc: at(2), locations: [at(2), at(2)] } },
      b: { 0: [2, 0] },
      fnMap: {},
      f: { 0: 1, 1: 0 },
    });
    write(
      `${COVERAGE_DIR}/coverage-final.json`,
      JSON.stringify({
        a: file(`${root}/src/a.ts`),
        b: file("/elsewhere/b.ts"),
        c: file(`${root}/node_modules/c.js`),
      }),
    );
    write(
      REPORT_PATH,
      JSON.stringify({ testResults: [], coverageMap: { a: 1 } }),
    );
    write(COVERAGE_SCRIPT_PATH, COVERAGE_SCRIPT);
    execFileSync("node", [COVERAGE_SCRIPT_PATH], { cwd: dir });
    expect(read(COVERAGE_PATH)).toEqual({
      files: [
        {
          path: "src/a.ts",
          lines: [3, 4],
          branches: [1, 2],
          functions: [1, 2],
          covered: "1",
          partial: "2-3",
          missed: "5",
        },
      ],
    });
    expect(read(COVERED_TESTS_PATH)).toEqual({ testResults: [] });
  });

  it("reads what node --test measured", () => {
    write("package.json", '{"type":"module"}');
    write(
      "math.js",
      "export const sign = (n) => {\n  return n;\n};\nexport const never = () => {\n  return 1;\n};\n",
    );
    write(
      "math.test.js",
      'import { test } from "node:test";\nimport { sign } from "./math.js";\ntest("s", () => { sign(1); });\n',
    );
    write(NODE_REPORTER_PATH, NODE_REPORTER);
    const runner = detectRunner('{"scripts":{"test":"node --test"}}')!;
    const { command } = buildCommand(
      runner,
      { kind: "all" },
      { coverage: true },
    );
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    delete env.NODE_V8_COVERAGE;
    execFileSync("sh", ["-c", command], { cwd: dir, env });
    const { files } = read(COVERAGE_PATH);
    const math = files.find(
      (file: { path: string }) => file.path === "math.js",
    );
    expect(math.functions).toEqual([1, 2]);
    expect(firstLine(math.missed)).toBe(5);
    expect(read(REPORT_PATH).testResults).toHaveLength(1);
  });
});
