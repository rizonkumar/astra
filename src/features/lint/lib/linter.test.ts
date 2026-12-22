import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable, Writable } from "node:stream";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { lintChanges } from "./lint-changes";
import { Linter, type LintHost } from "./linter";

const CONFIG = `export default [{
  files: ["**/*.js"],
  rules: { "no-var": "error", "eqeqeq": ["warn", "always"], "no-debugger": "error" },
}];`;

/** Drives the real server and this repo's ESLint, in a folder of its own. */
describe("Linter", () => {
  let dir: string;
  let linter: Linter;
  let started = 0;

  const write = (name: string, content: string) =>
    fs.writeFileSync(path.join(dir, name), content);

  beforeEach(() => {
    dir = fs.realpathSync(
      fs.mkdtempSync(path.join(os.tmpdir(), "flint-lint-")),
    );
    fs.mkdirSync(path.join(dir, "node_modules/.flint"), { recursive: true });
    write("package.json", '{ "type": "module" }');
    started = 0;
    const host: LintHost = {
      installedFiles: () => ({
        readFile: (file) => fs.promises.readFile(path.join(dir, file), "utf8"),
      }),
      writeToolFile: async (file, content) => write(file, content),
      startTool: async (script) => {
        started += 1;
        const child = spawn(process.execPath, [script], { cwd: dir });
        const input = Writable.toWeb(child.stdin).getWriter();
        return {
          input: new WritableStream<string>({
            write: (line) => input.write(Buffer.from(line)),
          }),
          output: Readable.toWeb(child.stdout).pipeThrough(
            new TextDecoderStream() as never,
          ) as ReadableStream<string>,
          exit: new Promise((resolve) =>
            child.on("exit", (c) => resolve(c ?? 1)),
          ),
          kill: () => void child.kill(),
        };
      },
    };
    linter = new Linter(host);
  });

  afterEach(() => {
    linter.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const install = () =>
    fs.symlinkSync(
      path.resolve("node_modules/eslint"),
      path.join(dir, "node_modules/eslint"),
    );

  it("reports problems with their place and fixes, from one process", async () => {
    install();
    write("eslint.config.js", CONFIG);
    const text = "let a = 1;\nif (a == 2) a = 3;\nvar b = a;\n";
    const problems = await linter.lint("a.js", text);
    expect(problems).toMatchObject([
      { rule: "eqeqeq", severity: "warning", line: 2, column: 7 },
      { rule: "no-var", severity: "error", line: 3, column: 1 },
    ]);
    const [equals, variable] = problems!;
    expect(text.slice(equals.from, equals.to)).toBe("==");
    const [{ edits }] = variable.fixes;
    expect(text.slice(edits[0].from, edits[0].to) + edits[0].text).toContain(
      "let",
    );
    // Syntax errors are left to the type checker, unknown files to nobody.
    expect(await linter.lint("b.js", "let = = 1")).toEqual([]);
    expect(await linter.lint("c.css", "a {}")).toEqual([]);
    expect(linter.lint("b.js", "let = = 1")).toBe(
      linter.lint("b.js", "let = = 1"),
    );
    expect(started).toBe(1);

    write("eslint.config.js", "export default [];");
    linter.restart();
    expect(await linter.lint("a.js", text)).toEqual([]);
  });

  it("stays quiet without ESLint or a configuration, and says why it broke", async () => {
    expect(await linter.lint("a.js", "var a;")).toBeNull();
    expect(started).toBe(0);
    install();
    linter.retry();
    expect(await linter.lint("a.js", "var a;")).toBeNull();
    expect(linter.failure).toBeNull();
    write("eslint.config.js", 'throw new Error("bad config");');
    linter.retry();
    expect(await linter.lint("a.js", "var a;")).toBeNull();
    expect(linter.failure).toBe("bad config");
    write("eslint.config.js", CONFIG);
    linter.retry();
    expect(await linter.lint("a.js", "var a;")).toHaveLength(1);
    expect(linter.failure).toBeNull();
  });
});

describe("lintChanges", () => {
  const problem = (rule: string, severity: "error" | "warning" = "error") => ({
    from: 0,
    to: 1,
    line: 1,
    column: 1,
    severity,
    message: rule,
    rule,
    fixes: [],
  });

  it("only blames a change for the errors it brought in", async () => {
    const lintFiles = vi
      .fn()
      .mockResolvedValueOnce([
        [
          problem("old"),
          problem("old"),
          problem("new"),
          problem("w", "warning"),
          problem("import/no-unresolved"),
        ],
        [problem("fresh")],
      ])
      .mockResolvedValueOnce([[problem("old")]]);
    const errors = await lintChanges(
      { lintFiles },
      {
        now: new Map([
          ["a.ts", "2"],
          ["b.ts", "b"],
          ["c.md", "c"],
        ]),
        before: new Map([["a.ts", "1"]]),
        changed: new Set(["a.ts", "b.ts", "c.md", "deleted.ts"]),
      },
    );
    expect(errors.map(({ path, rule }) => `${path} ${rule}`)).toEqual([
      "a.ts old",
      "a.ts new",
      "b.ts fresh",
    ]);
  });
});
