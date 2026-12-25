import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import * as ts from "typescript";
import { describe, expect, it } from "vitest";

import {
  CodeChecker,
  describeCodeCheck,
  type CodeCheckInput,
} from "./code-checker";
import type { TypesFs } from "./package-types";
import { TsService } from "./ts-service";

const folder = path.join(process.cwd(), "node_modules/typescript/lib");
const libs = Object.fromEntries(
  readdirSync(folder)
    .filter((name) => /^lib\..*d\.ts$/.test(name))
    .map((name) => [name, readFileSync(path.join(folder, name), "utf8")]),
);

const TSCONFIG = JSON.stringify({ compilerOptions: { strict: true } });

/** node_modules with the given files. */
const installed = (files: Record<string, string>): TypesFs => ({
  readdir: async (dir) => {
    const names = new Map<string, boolean>();
    for (const file of Object.keys(files)) {
      if (!file.startsWith(`${dir}/`)) continue;
      const [name, ...rest] = file.slice(dir.length + 1).split("/");
      names.set(name, rest.length > 0);
    }
    if (names.size === 0) throw new Error("ENOENT");
    return [...names].map(([name, isFolder]) => ({
      name,
      isDirectory: () => isFolder,
    }));
  },
  readFile: async (file) => files[file],
});

const setup = (timeLimitMs?: number) => {
  const service = new TsService(ts, libs);
  const checker = new CodeChecker(async (method, ...args) => {
    const run = service[method] as (...values: unknown[]) => unknown;
    return run(...args) as never;
  }, timeLimitMs);
  return (
    before: Record<string, string>,
    now: Record<string, string>,
    fs: CodeCheckInput["fs"] = installed({}),
  ) =>
    checker.check({
      before: new Map(Object.entries(before)),
      now: new Map(Object.entries(now)),
      changed: new Set(
        [...Object.keys(before), ...Object.keys(now)].filter(
          (name) => before[name] !== now[name],
        ),
      ),
      fs,
    });
};

describe("CodeChecker", () => {
  it("reports errors the change caused, also in files it didn't touch", async () => {
    const check = setup();
    const before = {
      "tsconfig.json": TSCONFIG,
      "util.ts": "export const add = (a: number) => a;",
      "app.ts":
        'import { add } from "./util";\nadd(1);\nconst old: string = 1;',
    };
    const result = await check(before, {
      ...before,
      "util.ts": "export const add = (a: string) => a;",
    });
    expect(result).toMatchObject({ typed: true, complete: true });
    expect(result.errors).toMatchObject([
      { path: "app.ts", line: 2, column: 5, code: 2345 },
    ]);
  });

  it("counts repeated errors, and finds none after a fix", async () => {
    const check = setup();
    const before = { "tsconfig.json": TSCONFIG, "a.ts": "gone();" };
    const twice = await check(before, {
      ...before,
      "a.ts": "gone();\ngone();",
    });
    expect(twice.errors).toHaveLength(1);
    const fixed = await check(before, { ...before, "a.ts": "" });
    expect(fixed.errors).toEqual([]);
    expect(describeCodeCheck(fixed)).toBe("");
  });

  it("only trusts package types once every declared package is there", async () => {
    const check = setup();
    const before = {
      "tsconfig.json": TSCONFIG,
      "package.json": '{"dependencies":{"lib":"1"}}',
    };
    const now = {
      ...before,
      "a.ts": 'import { n } from "lib";\nexport const s: string = n;',
    };
    const modules: Record<string, string> = {};
    const fs = installed(modules);
    const missing = await check(before, now, fs);
    expect(missing).toMatchObject({ errors: [], typed: false });
    expect(describeCodeCheck(missing)).toContain("without package types");

    Object.assign(modules, {
      "node_modules/lib/package.json": '{"types":"index.d.ts"}',
      "node_modules/lib/index.d.ts": "export declare const n: number;",
    });
    const there = await check(before, now, fs);
    expect(there.typed).toBe(true);
    expect(there.errors).toMatchObject([{ path: "a.ts", code: 2322 }]);
  });

  it("reports a package that isn't in package.json, but no asset imports", async () => {
    const check = setup();
    const before = { "tsconfig.json": TSCONFIG, "package.json": "{}" };
    const result = await check(before, {
      ...before,
      "a.ts":
        'import "./a.css";\nimport logo from "./logo.svg";\nimport x from "nope";\nexport { logo, x };',
    });
    expect(result.errors).toMatchObject([{ code: 2307, line: 3 }]);
  });

  it("only gives certain errors without a tsconfig or a container", async () => {
    const check = setup();
    const wrong = {
      "a.ts":
        "export const a: string = 1;\nmissing();\nexport const b: Date = {};",
    };
    for (const result of [
      await check({}, wrong),
      await check({}, { ...wrong, "tsconfig.json": TSCONFIG }, null),
    ]) {
      expect(result.typed).toBe(false);
      expect(result.errors.map(({ code }) => code)).toEqual([2322, 2304]);
    }
  });

  it("checks the changed files even when time is up", async () => {
    const check = setup(-1);
    const before = { "tsconfig.json": TSCONFIG, "b.ts": "export {};" };
    const result = await check(before, { ...before, "a.ts": "gone();" });
    expect(result.complete).toBe(false);
    expect(result.errors).toMatchObject([{ path: "a.ts" }]);
  });
});
