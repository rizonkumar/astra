import { describe, expect, it } from "vitest";

import {
  filterProblems,
  fixRequest,
  mergeProblems,
  parseProblems,
  type Problem,
} from "./problems";

describe("parseProblems", () => {
  it("parses tsc output", () => {
    const [problem] = parseProblems(
      "src/App.tsx(12,5): error TS2322: Type 'x' is not assignable.",
    );
    expect(problem).toMatchObject({
      path: "src/App.tsx",
      line: 12,
      column: 5,
      severity: "error",
    });
  });

  it("knows files of Next.js routes, and folders called project", () => {
    const paths = parseProblems(
      [
        "src/app/[id]/(shop)/page.tsx(12,5): error TS2322: Wrong",
        "app/$slug.tsx:3:1 - error TS2322: Wrong",
        "/home/project/app/[[...all]]/page.tsx:4:2: error: Wrong",
        "src/project/a.ts(1,1): error TS1: Wrong",
        "/home/project/project/b.ts(1,1): error TS1: Wrong",
        "/home/flint-branches/abc-2/src/c.ts(1,1): error TS1: Wrong",
      ].join("\n"),
    ).map(({ path }) => path);
    expect(paths).toEqual([
      "src/app/[id]/(shop)/page.tsx",
      "app/$slug.tsx",
      "app/[[...all]]/page.tsx",
      "src/project/a.ts",
      "project/b.ts",
      "src/c.ts",
    ]);
  });

  it("only keeps problems after the last reset line", () => {
    const problems = parseProblems(
      [
        "src/Old.tsx(1,1): error TS1: old",
        "[vite] hmr update /src/App.tsx",
        "src/New.tsx(2,2): error TS2: new",
      ].join("\n"),
    );
    expect(problems.map((p) => p.path)).toEqual(["src/New.tsx"]);
  });

  it("pairs an esbuild header with the location right below it", () => {
    const [problem] = parseProblems(
      ['✘ [ERROR] Could not resolve "x"', "", "    src/main.ts:3:7:"].join(
        "\n",
      ),
    );
    expect(problem).toMatchObject({ path: "src/main.ts", line: 3, column: 7 });
  });

  it("does not pair an esbuild header with a location far below it", () => {
    const filler = Array.from({ length: 12 }, () => "unrelated output");
    const problems = parseProblems(
      [
        '✘ [ERROR] Could not resolve "x"',
        ...filler,
        "    src/other.ts:1:1:",
      ].join("\n"),
    );
    expect(problems).toEqual([]);
  });
});

describe("mergeProblems", () => {
  const problem = (path: string, message: string, source = "ts"): Problem => ({
    path,
    line: 1,
    column: 1,
    severity: "error",
    message,
    source,
  });

  it("prefers live errors for files the editor checks", () => {
    const output = [
      problem("a.ts", "stale"),
      problem("a.ts", "lint", "eslint"),
      problem("b.ts", "from build"),
    ];
    const editor = new Map([["a.ts", [problem("a.ts", "live")]]]);
    expect(mergeProblems(output, editor).map(({ message }) => message)).toEqual(
      ["live", "lint", "from build"],
    );
    expect(
      mergeProblems(output, new Map([["a.ts", []]])).map(
        ({ message }) => message,
      ),
    ).toEqual(["lint", "from build"]);
    const lint = new Map([["a.ts", [problem("a.ts", "now", "eslint eqeqeq")]]]);
    expect(
      mergeProblems(output, editor, lint).map(({ message }) => message),
    ).toEqual(["live", "now", "from build"]);
  });

  it("adds a check of all files, unless the editor knows better", () => {
    const output = [problem("b.ts", "old build"), problem("c.ts", "build")];
    const files = new Map([
      ["a.ts", [problem("a.ts", "checked")]],
      ["b.ts", []],
      ["d.ts", [problem("d.ts", "hidden")]],
    ]);
    const editor = new Map([["a.ts", [problem("a.ts", "live")]]]);
    const merged = (isCurrent: boolean) =>
      mergeProblems(output, editor, undefined, undefined, {
        files,
        isCurrent,
      }).map(({ message }) => message);
    expect(merged(true)).toEqual(["live", "hidden", "build"]);
    // An old check doesn't overrule what the build says.
    expect(merged(false)).toEqual(["live", "hidden", "old build", "build"]);
  });
});

describe("fixRequest", () => {
  it("hands over one file's problems, not all of a very long list", () => {
    const problems = Array.from({ length: 70 }, (_, index) => ({
      path: "a.ts",
      line: index + 1,
      column: 2,
      severity: "error" as const,
      message: "Wrong",
      source: "ts",
    }));
    const { title, output, request } = fixRequest("src/a.ts", problems, true);
    expect(title).toBe("Problems in a.ts");
    expect(output.split("\n")[0]).toBe("src/a.ts:1:2 error: Wrong [ts]");
    expect(output.split("\n").at(-1)).toBe("… and 10 more in this file");
    expect(request).toContain("on the branch open in the editor");
    expect(fixRequest("a.ts", problems.slice(0, 1), false).request).toMatch(
      /^Fix this problem in a.ts\. /,
    );
  });
});

describe("filterProblems", () => {
  const problem = (
    path: string,
    severity: Problem["severity"],
    message: string,
    source?: string,
  ): Problem => ({ path, line: 1, column: 1, severity, message, source });
  const problems = [
    problem("src/App.tsx", "error", "Cannot find name 'total'.", "ts"),
    problem("src/App.tsx", "warning", "Unused variable", "eslint no-unused"),
    problem("src/lib/total.ts", "error", "Expected ;"),
  ];
  const all = { text: "", errorsOnly: false, path: null };

  it("keeps the list as it is without a filter", () => {
    expect(filterProblems(problems, { ...all, text: "  " })).toBe(problems);
  });

  it("looks for every word in the message, the file and the source", () => {
    const found = (text: string) =>
      filterProblems(problems, { ...all, text }).map((item) =>
        problems.indexOf(item),
      );
    expect(found("TOTAL")).toEqual([0, 2]);
    expect(found("app eslint")).toEqual([1]);
    expect(found("app nothing")).toEqual([]);
  });

  it("keeps to errors and to one file, together too", () => {
    const only = { ...all, errorsOnly: true, path: "src/App.tsx" };
    expect(filterProblems(problems, only)).toEqual([problems[0]]);
    // Not a file whose path only starts or ends the same.
    expect(filterProblems(problems, { ...all, path: "App.tsx" })).toEqual([]);
  });
});
