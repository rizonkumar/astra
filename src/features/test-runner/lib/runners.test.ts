import { describe, expect, it } from "vitest";

import { buildCommand, detectRunner, isTestFile } from "./runners";

const pkg = (test?: string, devDependencies = {}) =>
  JSON.stringify({ scripts: test ? { test } : {}, devDependencies });

describe("detectRunner", () => {
  it("reads the script first, then the packages", () => {
    expect(detectRunner(pkg("vitest run"))?.id).toBe("vitest");
    expect(detectRunner(pkg("jest", { vitest: "1" }))?.id).toBe("jest");
    expect(detectRunner(pkg("node --test"))?.id).toBe("node");
    expect(detectRunner(pkg(undefined, { vitest: "1" }))?.id).toBe("vitest");
  });

  it("is null for no runner, another runner or a broken package.json", () => {
    expect(detectRunner(pkg())).toBeNull();
    expect(detectRunner(pkg("mocha"))).toBeNull();
    expect(detectRunner("{")).toBeNull();
    expect(detectRunner(undefined)).toBeNull();
  });

  it("keeps the script's variables and config", () => {
    const runner = detectRunner(
      pkg("NODE_OPTIONS=--experimental-vm-modules jest --config jest.ci.js"),
    )!;
    expect(buildCommand(runner, { kind: "all" }).label).toBe(
      "NODE_OPTIONS=--experimental-vm-modules npx jest --config jest.ci.js",
    );
    for (const env of [
      'NODE_OPTIONS="--experimental-vm-modules --no-warnings"',
      "TZ='Europe/Berlin' NODE_OPTIONS='--experimental-vm-modules'",
    ]) {
      const quoted = detectRunner(pkg(`${env} jest`))!;
      expect(buildCommand(quoted, { kind: "all" }).label).toBe(
        `${env} npx jest`,
      );
    }
    // What the shell would work out first is left out.
    const computed = detectRunner(pkg('A="$(date)" jest'))!;
    expect(buildCommand(computed, { kind: "all" }).label).toBe("npx jest");
  });
});

describe("buildCommand", () => {
  const vitest = detectRunner(pkg("vitest"))!;

  it("writes a report next to the packages", () => {
    const { command, label } = buildCommand(vitest, { kind: "all" });
    expect(label).toBe("npx vitest run");
    expect(command).toContain(
      "--outputFile.json=node_modules/.flint/tests.json",
    );
  });

  it("never lets a name or path reach the shell unquoted", () => {
    const { command } = buildCommand(vitest, {
      kind: "test",
      path: "src/it's $(here).test.ts",
      fullName: "math adds'; rm -rf / $(x) [1]",
    });
    expect(command).toContain(`'src/it'\\''s $(here).test.ts'`);
    expect(command).toContain("-t 'math adds.. rm .rf . ..x. .1.$'");
  });

  it("treats a path as itself where the runner reads patterns", () => {
    const jest = detectRunner(pkg("jest"))!;
    expect(
      buildCommand(jest, { kind: "file", path: "app/[id].test.ts" }).label,
    ).toBe("npx jest app/.id..test.ts");
  });

  it("keeps what node --test needs and swaps the files", () => {
    const node = detectRunner(pkg("node --import tsx --test test/*.test.ts"))!;
    expect(buildCommand(node, { kind: "all" }).label).toBe(
      "node --import tsx --test test/*.test.ts",
    );
    expect(
      buildCommand(node, { kind: "file", path: "test/a.test.ts" }).label,
    ).toBe("node --import tsx --test test/a.test.ts");
  });

  it("keeps an option after --test together with its word", () => {
    const node = detectRunner(
      pkg("node --test --import tsx -r ./setup.js --test-reporter dot test/"),
    )!;
    expect(buildCommand(node, { kind: "all" }).label).toBe(
      "node --test --import tsx -r ./setup.js test/",
    );
    expect(buildCommand(node, { kind: "file", path: "a.test.ts" }).label).toBe(
      "node --test --import tsx -r ./setup.js a.test.ts",
    );
  });
});

it("knows test files by name or folder", () => {
  expect(isTestFile("src/a.test.ts")).toBe(true);
  expect(isTestFile("src/__tests__/a.js")).toBe(true);
  expect(isTestFile("src/testing.ts")).toBe(false);
  expect(isTestFile("node_modules/x/a.test.js")).toBe(false);
});
