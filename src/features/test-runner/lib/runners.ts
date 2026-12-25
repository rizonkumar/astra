/** Finding a project's test runner and building the commands that run it. */

export type RunnerId = "vitest" | "jest" | "node";

export interface Runner {
  id: RunnerId;
  /** `VAR=value ` pairs the test script starts with, kept in front. */
  env: string;
  /** Options of the test script that every run needs, e.g. `--config x`. */
  options: string;
}

/** What to run: everything, one file, or one test in a file. */
export type TestTarget =
  | { kind: "all" }
  | { kind: "file"; path: string }
  | { kind: "test"; path: string; fullName: string };

export const RUNNER_LABEL: Record<RunnerId, string> = {
  vitest: "Vitest",
  jest: "Jest",
  node: "Node test runner",
};

/** Next to the packages, so nothing of it reaches the project's files. */
const TOOL_DIR = "node_modules/.flint";
export const REPORT_PATH = `${TOOL_DIR}/tests.json`;
export const NODE_REPORTER_PATH = `${TOOL_DIR}/node-reporter.mjs`;
/** The runner's own coverage report; big. */
export const COVERAGE_DIR = `${TOOL_DIR}/coverage`;
/** What Flint reads: only which lines ran. */
export const COVERAGE_PATH = `${TOOL_DIR}/coverage.json`;
/** The test report of a coverage run, without the coverage in it. */
export const COVERED_TESTS_PATH = `${TOOL_DIR}/covered-tests.json`;
export const COVERAGE_SCRIPT_PATH = `${TOOL_DIR}/coverage-script.mjs`;

const TEST_FILE =
  /(?:\.(?:test|spec)\.[cm]?[jt]sx?$)|(?:__tests__\/.+\.[cm]?[jt]sx?$)/;

export const isTestFile = (path: string) =>
  TEST_FILE.test(path) && !path.split("/").includes("node_modules");

const ENV_PREFIX =
  /^(?:cross-env\s+)?((?:[A-Za-z_]\w*=(?:[^\s'"$`]|'[^']*'|"[^"$`\\]*")*\s+)*)/;
const CONFIG = /(?:^|\s)(?:--config|-c)(?:=|\s+)([^\s'"$`;&|]+)/;

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" ? (value as Record<string, unknown>) : {};

/** The runner a package.json uses, or null when Flint knows none of its. */
export const detectRunner = (
  packageJson: string | undefined,
): Runner | null => {
  let parsed: Record<string, unknown>;
  try {
    parsed = record(JSON.parse(packageJson ?? ""));
  } catch {
    return null;
  }
  const scriptOf = record(parsed.scripts).test;
  const script = typeof scriptOf === "string" ? scriptOf.trim() : "";
  const installed = {
    ...record(parsed.dependencies),
    ...record(parsed.devDependencies),
  };

  const uses = (id: "vitest" | "jest") =>
    new RegExp(`(?:^|[\\s/])${id}(?:\\.js)?(?:\\s|$)`).test(script);
  let id: RunnerId | null = null;
  if (uses("vitest")) id = "vitest";
  else if (uses("jest")) id = "jest";
  else if (/(?:^|\s)--test(?:\s|$)/.test(script)) id = "node";
  else if (installed.vitest) id = "vitest";
  else if (installed.jest) id = "jest";
  if (!id) return null;

  const env = ENV_PREFIX.exec(script)?.[1] ?? "";
  if (id === "node") {
    // Everything that makes `node --test` work, e.g. `node --import tsx`.
    const plain = /^[^;&|<>()$`]+$/.test(script);
    const command = plain
      ? script.replace(/^cross-env\s+/, "").slice(env.length)
      : "node --test";
    return { id, env: plain ? env : "", options: command };
  }
  const config = uses(id) ? CONFIG.exec(script)?.[1] : undefined;
  return { id, env, options: config ? `--config ${config}` : "" };
};

/** One shell word, whatever is in it. */
const quote = (text: string) =>
  /^[\w@%+=:,./-]+$/.test(text) ? text : `'${text.replace(/'/g, `'\\''`)}'`;

/**
 * A pattern for exactly this test's name. Anything that could mean something
 * to the shell or in a pattern becomes "any character".
 */
const namePattern = (fullName: string) =>
  `'${fullName.replace(/[^A-Za-z0-9_ ]/g, ".")}$'`;

/** Paths are patterns to these runners: `[id].test.ts` must match itself. */
const pathPattern = (runner: RunnerId, path: string) =>
  runner === "jest"
    ? quote(path.replace(/[[\](){}^$*+?|\\]/g, "."))
    : quote(path);

const join = (...parts: string[]) => parts.filter(Boolean).join(" ");

/** Node's options that take the next word, when it isn't joined with `=`. */
const TAKES_VALUE = new Set([
  "--import",
  "--require",
  "-r",
  "--loader",
  "--experimental-loader",
  "--conditions",
  "-C",
  "--env-file",
  "--test-concurrency",
  "--test-timeout",
  "--test-name-pattern",
  "--test-reporter",
  "--test-reporter-destination",
]);

/** The runner's flags apart from what it runs, split at the file arguments. */
const nodeParts = (command: string) => {
  const words = command.split(/\s+/);
  const at = words.indexOf("--test");
  const rest = words.slice(at + 1);
  const flags: string[] = [];
  const files: string[] = [];
  for (let index = 0; index < rest.length; index++) {
    const word = rest[index];
    if (!word.startsWith("-")) {
      files.push(word);
      continue;
    }
    const option =
      TAKES_VALUE.has(word) && index + 1 < rest.length
        ? `${word} ${rest[++index]}`
        : word;
    // Flint sets its own reporters, and a watcher never ends.
    if (!/^--(?:test-reporter|watch)/.test(option)) flags.push(option);
  }
  return {
    before: words.slice(0, at + 1).join(" "),
    flags: flags.join(" "),
    files: files.join(" "),
  };
};

const NODE_COVERAGE = "--experimental-test-coverage";

/**
 * Last in the command: Jest's options would take a path after them as their
 * own. They win over the project's config, so nothing lands in its folders.
 */
const COVERAGE_OPTIONS = {
  vitest: `--coverage.enabled --coverage.provider=istanbul --coverage.reportOnFailure --coverage.reporter=json --coverage.reportsDirectory=${COVERAGE_DIR}`,
  jest: `--coverage --coverageProvider=babel --coverageReporters=json --coverageDirectory=${COVERAGE_DIR}`,
};

/**
 * `label` is what a person would type; `command` also writes the reports
 * Flint reads.
 */
export const buildCommand = (
  runner: Runner,
  target: TestTarget,
  { coverage = false }: { coverage?: boolean } = {},
) => {
  const { id, env, options } = runner;
  if (id === "node") {
    // It can't reliably run one test by its full name, so its file runs.
    const { before, flags: own, files } = nodeParts(options);
    const flags =
      coverage && !own.includes(NODE_COVERAGE) ? join(own, NODE_COVERAGE) : own;
    const what = target.kind === "all" ? files : quote(target.path);
    return {
      label: `${env}${join(before, flags, what)}`,
      command: `${env}${join(
        before,
        flags,
        "--test-reporter=spec --test-reporter-destination=stdout",
        `--test-reporter=./${NODE_REPORTER_PATH} --test-reporter-destination=${REPORT_PATH}`,
        what,
      )}`,
    };
  }
  const base = `npx --no-install ${id === "vitest" ? "vitest run" : "jest"}`;
  const what =
    target.kind === "all"
      ? ""
      : join(
          pathPattern(id, target.path),
          target.kind === "test" ? `-t ${namePattern(target.fullName)}` : "",
        );
  const report =
    id === "vitest"
      ? `--reporter=default --reporter=json --outputFile.json=${REPORT_PATH}`
      : `--json --outputFile=${REPORT_PATH} --testLocationInResults`;
  return {
    label: `${env}${join(
      base.replace("--no-install ", ""),
      what,
      options,
      coverage ? "--coverage" : "",
    )}`,
    command: `${env}${join(
      base,
      what,
      options,
      report,
      coverage ? COVERAGE_OPTIONS[id] : "",
    )}`,
  };
};

/**
 * Reports `node --test` in the shape Jest and Vitest use. Runs in the
 * container, on whatever Node it has.
 */
export const NODE_REPORTER = String.raw`import { writeFileSync } from "node:fs";
import { relative } from "node:path";

const ranges = (lines) => {
  const parts = [];
  for (let i = 0; i < lines.length; i++) {
    const from = lines[i];
    while (lines[i + 1] === lines[i] + 1) i++;
    parts.push(from === lines[i] ? String(from) : from + "-" + lines[i]);
  }
  return parts.join(",");
};
const hit = ({ count }) => count > 0;
const writeCoverage = ({ files, workingDirectory }) => {
  const result = files.map((file) => {
    const lines = file.lines || [];
    const partial = new Set(
      (file.branches || []).filter((branch) => !hit(branch)).map(({ line }) => line),
    );
    const pick = (test) => ranges(lines.filter(test).map(({ line }) => line));
    const ratio = (items = []) => [items.filter(hit).length, items.length];
    return {
      path: relative(workingDirectory, file.path).replaceAll("\\", "/"),
      lines: ratio(lines),
      branches: ratio(file.branches),
      functions: ratio(file.functions),
      covered: pick((line) => hit(line) && !partial.has(line.line)),
      partial: pick((line) => hit(line) && partial.has(line.line)),
      missed: pick((line) => !hit(line)),
    };
  });
  writeFileSync("${COVERAGE_PATH}", JSON.stringify({ files: result }));
};

export default async function* (source) {
  const files = new Map();
  const errors = new Map();
  const stack = [];
  const fileOf = (name) => {
    if (!files.has(name)) {
      files.set(name, { name, status: "passed", message: "", assertionResults: [] });
    }
    return files.get(name);
  };
  for await (const { type, data } of source) {
    if (type === "test:coverage") {
      writeCoverage(data.summary);
      continue;
    }
    if (type === "test:stderr") {
      errors.set(data.file, (errors.get(data.file) || "") + data.message);
      continue;
    }
    if (type === "test:start") {
      stack.length = data.nesting;
      stack.push(data.name);
      continue;
    }
    if (type !== "test:pass" && type !== "test:fail") continue;
    const error = data.details && data.details.error;
    if (error && error.failureType === "subtestsFailed") continue;
    if (data.details && data.details.type === "suite" && !error) continue;
    const path = data.file || data.name;
    const file = fileOf(path);
    const wholeFile =
      data.nesting === 0 &&
      (path === data.name || path.endsWith("/" + data.name.replace(/^\.?\//, "")));
    const failed = type === "test:fail" && !data.todo;
    if (failed) file.status = "failed";
    if (wholeFile) {
      if (failed) file.message = errors.get(data.name) || errors.get(path) || "The file failed to run.";
      continue;
    }
    const cause = error && (error.cause || error);
    file.assertionResults.push({
      ancestorTitles: stack.slice(0, data.nesting),
      title: data.name,
      status: data.skip !== undefined || data.todo !== undefined ? "skipped" : failed ? "failed" : "passed",
      duration: data.details && data.details.duration_ms,
      failureMessages: failed ? [String((cause && cause.stack) || cause || "Failed")] : [],
      location: data.line ? { line: data.line } : null,
    });
  }
  yield JSON.stringify({ testResults: [...files.values()] });
}
`;
