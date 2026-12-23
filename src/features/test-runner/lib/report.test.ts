import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { countTests } from "./counts";
import { NODE_REPORTER } from "./runners";
import {
  describeFailures,
  findTestLine,
  mergeResults,
  parseReport,
} from "./report";

const result = (tests: object[], extra = {}) =>
  JSON.stringify({
    testResults: [
      {
        name: "/home/project/src/math.test.ts",
        status: "passed",
        assertionResults: tests,
        ...extra,
      },
    ],
  });

const add = (status: string, failureMessages: string[] = []) => ({
  ancestorTitles: ["math"],
  title: "adds",
  status,
  duration: 2,
  failureMessages,
});
const take = (status: string) => ({
  ancestorTitles: ["math"],
  title: "takes",
  status,
});

describe("parseReport", () => {
  it("reads tests, and the failing line from the stack", () => {
    const [file] = parseReport(
      result([
        add("failed", [
          "\u001b[31mError: nope\u001b[39m\n at x (/home/project/src/math.test.ts:7:3)",
        ]),
        take("pending"),
      ]),
    )!;
    expect(file).toMatchObject({ path: "src/math.test.ts", status: "failed" });
    expect(file.tests[0]).toMatchObject({
      fullName: "math adds",
      status: "failed",
      line: 7,
    });
    expect(file.tests[0].message).toMatch(/^Error: nope/);
    expect(file.tests[1].status).toBe("skipped");
  });

  it("keeps why a file couldn't load, and counts it as a failure", () => {
    const files = parseReport(
      result([], { status: "failed", message: "Cannot find ./math" }),
    )!;
    expect(files[0].message).toBe("Cannot find ./math");
    expect(countTests(files).failed).toBe(1);
    expect(describeFailures(files)).toContain("Cannot find ./math");
  });

  it("is null for anything else", () => {
    expect(parseReport("")).toBeNull();
    expect(parseReport("{}")).toBeNull();
  });
});

it("keeps what is known of the tests a one-test run skipped", () => {
  const before = parseReport(result([add("failed", ["x"]), take("passed")]))!;
  const next = parseReport(result([add("passed"), take("skipped")]))!;
  const [file] = mergeResults(before, next, {
    path: "src/math.test.ts",
    fullName: "math adds",
  });
  expect(file.status).toBe("passed");
  expect(file.tests.map((test) => test.status)).toEqual(["passed", "passed"]);
});

it("finds the line a test is written on", () => {
  const text = "// adds\nimport x\nit('adds', () => {})";
  expect(findTestLine(text, "adds")).toBe(3);
  expect(findTestLine(text, "gone")).toBeNull();
});

it("reads what the Node reporter writes", async () => {
  const dir = await mkdtemp(join(tmpdir(), "flint-tests-"));
  try {
    await writeFile(join(dir, "reporter.mjs"), NODE_REPORTER);
    await writeFile(
      join(dir, "a.test.mjs"),
      `import { describe, it, test } from "node:test";
describe("outer", () => {
  it("ok", () => {});
  it("bad", () => { throw new Error("boom"); });
  it.skip("later", () => {});
});
test("alone", () => {});`,
    );
    await writeFile(join(dir, "b.test.mjs"), `throw new Error("no load");`);
    const env = { ...process.env };
    // Set when vitest itself runs under a test runner; it changes the output.
    delete env.NODE_TEST_CONTEXT;
    await new Promise<void>((resolve) =>
      execFile(
        "node",
        [
          "--test",
          "--test-reporter=./reporter.mjs",
          "--test-reporter-destination=out.json",
          "a.test.mjs",
          "b.test.mjs",
        ],
        { cwd: dir, env },
        () => resolve(),
      ),
    );
    const files = parseReport(await readFile(join(dir, "out.json"), "utf8"))!;
    const a = files.find((file) => file.path.endsWith("a.test.mjs"))!;
    expect(a.tests.map((test) => [test.fullName, test.status])).toEqual([
      ["outer ok", "passed"],
      ["outer bad", "failed"],
      ["outer later", "skipped"],
      ["alone", "passed"],
    ]);
    expect(a.tests[1].message).toContain("boom");
    const b = files.find((file) => file.path.endsWith("b.test.mjs"))!;
    expect(b).toMatchObject({ status: "failed", tests: [] });
    expect(b.message).toContain("no load");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
