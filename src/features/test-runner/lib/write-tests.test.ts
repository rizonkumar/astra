import { describe, expect, it } from "vitest";

import { detectRunner } from "./runners";
import {
  canWriteTestsFor,
  findTestsLike,
  writeTestsRequest,
} from "./write-tests";

it("offers tests for code only", () => {
  expect(canWriteTestsFor("src/a.tsx")).toBe(true);
  expect(canWriteTestsFor("src/App.vue")).toBe(true);
  for (const path of [
    "src/a.test.ts",
    "src/types.d.ts",
    "vite.config.ts",
    "README.md",
    "a.css",
  ]) {
    expect(canWriteTestsFor(path)).toBe(false);
  }
});

describe("findTestsLike", () => {
  it("finds the file's own tests beside it", () => {
    expect(
      findTestsLike("src/a.ts", ["lib/a.test.ts", "src/__tests__/a.ts"]).own,
    ).toBe("src/__tests__/a.ts");
  });

  it("otherwise picks the nearest test as an example", () => {
    expect(
      findTestsLike("src/ui/a.tsx", [
        "lib/x.test.ts",
        "src/ui/b.test.tsx",
        "src/c.test.tsx",
      ]),
    ).toEqual({ own: null, example: "src/ui/b.test.tsx" });
    expect(findTestsLike("a.ts", [])).toEqual({ own: null, example: null });
  });
});

describe("writeTestsRequest", () => {
  const runner = detectRunner('{"scripts":{"test":"vitest"}}');

  it("names the runner, the example and the lines to cover", () => {
    const text = writeTestsRequest({
      path: "src/a.ts",
      runner,
      own: null,
      example: "src/b.test.ts",
      missed: "4-9,12",
    });
    expect(text).toContain("Write tests for src/a.ts with Vitest.");
    expect(text).toContain("Follow the style of src/b.test.ts.");
    expect(text).toContain("No test runs these lines yet: 4-9, 12.");
  });

  it("adds to tests the file already has", () => {
    const text = writeTestsRequest({
      path: "src/a.ts",
      runner,
      own: "src/a.test.ts",
      example: "src/b.test.ts",
      missed: null,
    });
    expect(text).toContain("Add them to src/a.test.ts");
    expect(text).toContain("`npx vitest run src/a.test.ts`");
    expect(text).not.toContain("b.test.ts");
    expect(text).not.toContain("No test runs");
  });

  it("asks for a runner when there is none", () => {
    expect(
      writeTestsRequest({
        path: "a.js",
        runner: null,
        own: null,
        example: null,
        missed: null,
      }),
    ).toContain("set up Vitest first");
  });
});
