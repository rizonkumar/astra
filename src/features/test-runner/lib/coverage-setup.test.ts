import { describe, expect, it } from "vitest";

import {
  addPackageCommand,
  COVERAGE_PACKAGE,
  editBetween,
  findMissingSetup,
  packageManagerOf,
} from "./coverage-setup";
import { buildCommand, detectRunner } from "./runners";

const reader = (versions: Record<string, string>) => async (path: string) => {
  const name = path.slice("node_modules/".length, -"/package.json".length);
  if (!versions[name]) throw new Error("ENOENT");
  return JSON.stringify({ version: versions[name] });
};

describe("findMissingSetup", () => {
  it("asks for the version that matches Vitest", async () => {
    expect(
      await findMissingSetup(
        "vitest",
        reader({ vitest: "3.2.4", "@vitest/coverage-v8": "3.2.4" }),
      ),
    ).toEqual({ name: COVERAGE_PACKAGE, version: "3.2.4", hasV8: true });
  });

  it("asks for nothing when coverage can run, or can't be helped", async () => {
    const ready = reader({ vitest: "3.2.4", [COVERAGE_PACKAGE]: "3.2.4" });
    expect(await findMissingSetup("vitest", ready)).toBeNull();
    expect(await findMissingSetup("vitest", reader({}))).toBeNull();
    expect(await findMissingSetup("jest", reader({}))).toBeNull();
  });

  it("never puts something odd in the command", async () => {
    const odd = reader({ vitest: "1.0.0; rm -rf /" });
    expect(await findMissingSetup("vitest", odd)).toBeNull();
  });
});

it("adds the package with the project's package manager", () => {
  const setup = { name: COVERAGE_PACKAGE, version: "3.2.4", hasV8: false };
  const pkg = (spec: string) =>
    JSON.stringify({ devDependencies: { vitest: spec } });
  expect(addPackageCommand(packageManagerOf(), setup, pkg("^3.2.0"))).toBe(
    "npm install --save-dev @vitest/coverage-istanbul@3.2.4",
  );
  expect(
    addPackageCommand(packageManagerOf("pnpm install"), setup, pkg("3.2.4")),
  ).toBe("pnpm add -D --save-exact @vitest/coverage-istanbul@3.2.4");
  expect(addPackageCommand("yarn", setup, "{")).toBe(
    "yarn add -D @vitest/coverage-istanbul@3.2.4",
  );
});

it.each([
  ['{"a":1}', '{"a":1,"b":2}'],
  ["aa", "aaa"],
  ["aaa", "aa"],
  ["", "new"],
  ["same", "same"],
])("turns %j into %j with one edit", (before, after) => {
  const edits = editBetween(before, after);
  const text = edits.reduce((all, { from, to, old, text }) => {
    expect(all.slice(from, to)).toBe(old);
    return all.slice(0, from) + text + all.slice(to);
  }, before);
  expect(text).toBe(after);
});

it("keeps Jest's coverage options after the test's path", () => {
  const jest = detectRunner('{"scripts":{"test":"jest"}}')!;
  const { command, label } = buildCommand(
    jest,
    { kind: "file", path: "a.test.js" },
    { coverage: true },
  );
  expect(label).toBe("npx jest a.test.js --coverage");
  expect(command.indexOf("a.test.js")).toBeLessThan(
    command.indexOf("--coverageReporters"),
  );
  expect(command).toContain("--coverageDirectory=node_modules/.flint/coverage");
});
