import { describe, expect, it } from "vitest";

import { mergeProblems, parseProblems, type Problem } from "./problems";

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
});
