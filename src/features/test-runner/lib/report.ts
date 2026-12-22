import { z } from "zod";

import { toPlainText } from "@/features/preview/lib/terminal-text";
import { normalizeProblemPath } from "@/features/projects/components/panel/problems";

/** Reading the JSON report Jest, Vitest and Flint's Node reporter write. */

export type TestStatus = "passed" | "failed" | "skipped";

export interface TestCase {
  /** Unique in its file. */
  id: string;
  title: string;
  /** The describe blocks around it, outer first. */
  suites: string[];
  /** Suites and title, as runners match names. */
  fullName: string;
  status: TestStatus;
  durationMs: number | null;
  /** Why it failed, as plain text. */
  message: string | null;
  /** 1-based, where the test or its failure is. */
  line: number | null;
}

export interface TestFile {
  path: string;
  status: TestStatus;
  /** Why the file itself couldn't run, e.g. a failed import. */
  message: string | null;
  tests: TestCase[];
}

const MAX_MESSAGE_CHARS = 6_000;

const assertion = z.object({
  ancestorTitles: z.array(z.string()).catch([]),
  title: z.string(),
  status: z.string(),
  duration: z.number().nullish().catch(null),
  failureMessages: z.array(z.string()).nullish().catch(null),
  location: z.object({ line: z.number() }).nullish().catch(null),
});

const report = z.object({
  testResults: z.array(
    z.object({
      name: z.string(),
      status: z.string().catch("passed"),
      message: z.string().nullish().catch(null),
      assertionResults: z.array(assertion).catch([]),
    }),
  ),
});

const STATUS: Record<string, TestStatus> = {
  passed: "passed",
  failed: "failed",
};

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The first line of `path` a stack trace names. */
export const lineInStack = (stack: string, path: string) => {
  const match = new RegExp(`(?:^|[/\\s(])${escaped(path)}:(\\d+)`).exec(stack);
  return match ? Number(match[1]) : null;
};

const clean = (message: string) =>
  toPlainText(message)
    .replaceAll("/home/project/", "")
    .trim()
    .slice(0, MAX_MESSAGE_CHARS);

/** The report's files by path, or null when `text` isn't one. */
export const parseReport = (text: string): TestFile[] | null => {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return null;
  }
  const parsed = report.safeParse(json);
  if (!parsed.success) return null;

  const files = new Map<string, TestFile>();
  for (const result of parsed.data.testResults) {
    const path = normalizeProblemPath(result.name);
    const file = files.get(path) ?? {
      path,
      status: "skipped" as TestStatus,
      message: null,
      tests: [],
    };
    const seen = new Set(file.tests.map((test) => test.id));
    for (const item of result.assertionResults) {
      const fullName = [...item.ancestorTitles, item.title]
        .filter(Boolean)
        .join(" ");
      let id = fullName;
      for (let copy = 2; seen.has(id); copy++) id = `${fullName} #${copy}`;
      seen.add(id);
      const status = STATUS[item.status] ?? "skipped";
      const message =
        status === "failed"
          ? clean((item.failureMessages ?? []).join("\n\n")) || "Failed"
          : null;
      file.tests.push({
        id,
        title: item.title,
        suites: item.ancestorTitles.filter(Boolean),
        fullName,
        status,
        durationMs: item.duration ?? null,
        message,
        line:
          (message ? lineInStack(message, path) : null) ??
          item.location?.line ??
          null,
      });
    }
    // Only when no test says it better: then the file didn't load.
    if (
      result.status === "failed" &&
      !file.tests.some((test) => test.status === "failed")
    ) {
      file.message = clean(result.message ?? "") || "This file couldn't run.";
    }
    files.set(path, { ...file, status: fileStatus(file, result.status) });
  }
  return [...files.values()];
};

const fileStatus = (file: TestFile, reported: string): TestStatus => {
  if (file.message || file.tests.some((test) => test.status === "failed")) {
    return "failed";
  }
  if (file.tests.some((test) => test.status === "passed")) return "passed";
  return reported === "passed" && file.tests.length === 0
    ? "passed"
    : "skipped";
};

/**
 * What is known after running part of the tests. A run of one test reports
 * its neighbours as skipped, so those keep what an earlier run said.
 */
export const mergeResults = (
  known: TestFile[],
  next: TestFile[],
  /** The one test that ran, by full name; absent: whole files did. */
  only?: { path: string; fullName: string },
) => {
  const byPath = new Map(known.map((file) => [file.path, file]));
  for (const file of next) {
    const before = byPath.get(file.path);
    if (!only) {
      byPath.set(file.path, file);
      continue;
    }
    if (file.path !== only.path) continue;
    if (!before || file.message) {
      byPath.set(file.path, file);
      continue;
    }
    const earlier = new Map(before.tests.map((test) => [test.id, test]));
    const tests = file.tests.map((test) =>
      test.status === "skipped" ? (earlier.get(test.id) ?? test) : test,
    );
    const merged = { ...file, tests };
    byPath.set(file.path, { ...merged, status: fileStatus(merged, "skipped") });
  }
  return [...byPath.values()].sort((a, b) => a.path.localeCompare(b.path));
};

export const countTests = (files: TestFile[]) => {
  const counts = { passed: 0, failed: 0, skipped: 0 };
  for (const file of files) {
    for (const test of file.tests) counts[test.status]++;
    if (file.message) counts.failed++;
  }
  return counts;
};

/** The 1-based line a test is written on, from the file's text. */
export const findTestLine = (text: string, title: string) => {
  const lines = text.split("\n");
  const call = /\b(?:it|test|describe|bench)\b/;
  const at = lines.findIndex((line) => call.test(line) && line.includes(title));
  const index = at === -1 ? lines.findIndex((l) => l.includes(title)) : at;
  return index === -1 ? null : index + 1;
};

/** Every failure as text for the agent. */
export const describeFailures = (files: TestFile[]) =>
  files
    .flatMap((file) => [
      ...(file.message ? [`${file.path}\n${file.message}`] : []),
      ...file.tests
        .filter((test) => test.status === "failed")
        .map((test) => `${file.path} › ${test.fullName}\n${test.message}`),
    ])
    .join("\n\n");
