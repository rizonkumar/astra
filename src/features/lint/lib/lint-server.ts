/** Where the server and its messages live: a folder the project never shows. */
const TOOL_DIR = "node_modules/.flint";
export const LINT_SERVER_PATH = `${TOOL_DIR}/lint-server.mjs`;
export const LINT_REQUEST_PATH = `${TOOL_DIR}/lint-request.json`;
export const LINT_RESPONSE_PATH = `${TOOL_DIR}/lint-response.json`;

/** What the server prints once the response to request `id` is written. */
export const lintMarker = (id: number) => `@@flint-lint ${id}@@`;

export interface LintRequest {
  id: number;
  files: { path: string; text: string }[];
}

interface RawEdit {
  range: [number, number];
  text: string;
}

/** The parts of an ESLint message that are used. */
export interface LintMessage {
  ruleId: string | null;
  severity: 1 | 2;
  message: string;
  line: number;
  column: number;
  endLine?: number;
  endColumn?: number;
  fix?: RawEdit;
  suggestions?: { desc: string; fix: RawEdit }[];
}

export type LintResponse =
  | { id: number; results: LintMessage[][] }
  /** The project has no ESLint configuration. */
  | { id: number; unconfigured: true }
  /** ESLint couldn't start, e.g. its configuration throws. */
  | { id: number; error: string };

/**
 * Runs in the project's container and keeps its ESLint loaded, because
 * loading it takes longer than checking a file. Texts travel in files: a
 * process's input is echoed and has a line limit. Written for Node, not
 * bundled.
 */
export const LINT_SERVER = `
import { createRequire } from "node:module";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";

const root = process.cwd();
const require = createRequire(join(root, "package.json"));
let engine;

const start = async () => {
  const { ESLint, loadESLint } = require("eslint");
  const Engine = loadESLint ? await loadESLint({ cwd: root }) : ESLint;
  return new Engine({ cwd: root });
};

const lint = async ({ path, text }) => {
  const filePath = join(root, path);
  if (await engine.isPathIgnored(filePath)) return [];
  const [result] = await engine.lintText(text, { filePath });
  // Syntax errors are the type checker's to report, and notes about the
  // file itself ("no matching configuration") have no line.
  return (result?.messages ?? [])
    .filter((message) => !message.fatal && message.line > 0)
    .map(({ ruleId, severity, message, line, column, endLine, endColumn, fix, suggestions }) => ({
      ruleId, severity, message, line, column, endLine, endColumn, fix,
      suggestions: suggestions?.map(({ desc, fix }) => ({ desc, fix })),
    }));
};

const answer = async () => {
  const { id, files } = JSON.parse(await readFile(${JSON.stringify(LINT_REQUEST_PATH)}, "utf8"));
  let response;
  try {
    engine ??= await start();
    const results = [];
    for (const file of files) results.push(await lint(file));
    response = { id, results };
  } catch (error) {
    engine = undefined;
    const missing =
      ["config-file-missing", "no-config-found"].includes(error?.messageTemplate) ||
      /could(?: not|n't) find (?:a |an )?(?:eslint\\.)?config/i.test(String(error?.message));
    response = missing
      ? { id, unconfigured: true }
      : { id, error: String(error?.message ?? error) };
  }
  await writeFile(${JSON.stringify(LINT_RESPONSE_PATH)}, JSON.stringify(response));
  process.stdout.write("\\n@@flint-lint " + id + "@@\\n");
};

let queue = Promise.resolve();
createInterface({ input: process.stdin, terminal: false }).on("line", (line) => {
  if (line.trim() === "lint") queue = queue.then(answer);
});
`.trimStart();
