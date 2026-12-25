import {
  isCodeFile,
  isIgnoredPath,
} from "@/features/intellisense/lib/code-files";

import { cutText } from "../../../../convex/lib/text";
import type { Linter, LintProblem, SourceFile } from "./linter";

const MAX_FILES = 40;
const MAX_FILE_CHARS = 200_000;
const MAX_LISTED = 30;
/**
 * These look for other files in the container, which has main's and not a
 * branch's. The type check finds missing imports on both.
 */
const LOOKS_AT_DISK =
  /^(?:import(?:-x)?|n|node)\/(?:no-unresolved|named|namespace|default|no-missing-(?:import|require))$/;

export interface LintError extends Pick<
  LintProblem,
  "line" | "column" | "message" | "rule"
> {
  path: string;
}

interface Change {
  now: ReadonlyMap<string, string>;
  before: ReadonlyMap<string, string>;
  changed: ReadonlySet<string>;
}

const errorsOf = (problems: LintProblem[]) =>
  problems.filter(
    ({ severity, rule }) => severity === "error" && !LOOKS_AT_DISK.test(rule),
  );

const keyOf = ({ rule, message }: LintProblem) => `${rule} ${message}`;

/**
 * The ESLint errors a change brought in, in the files it touched. Empty when
 * the project has no ESLint, or it can't run now.
 */
export const lintChanges = async (
  linter: Pick<Linter, "lintFiles">,
  { now, before, changed }: Change,
): Promise<LintError[]> => {
  const files: SourceFile[] = [...changed]
    .filter((path) => isCodeFile(path) && !isIgnoredPath(path))
    .flatMap((path) => {
      const text = now.get(path)?.replace(/\r\n?/g, "\n");
      return text === undefined || text.length > MAX_FILE_CHARS
        ? []
        : [{ path, text }];
    })
    .slice(0, MAX_FILES);
  const found = await linter.lintFiles(files);
  if (!found) return [];
  const failing = files.flatMap(({ path }, index) => {
    const errors = errorsOf(found[index]);
    return errors.length > 0 ? [{ path, errors }] : [];
  });

  const earlier = failing.flatMap(({ path }) => {
    const text = before.get(path)?.replace(/\r\n?/g, "\n");
    return text === undefined ? [] : [{ path, text }];
  });
  const previous = earlier.length > 0 ? await linter.lintFiles(earlier) : [];
  // Which errors are new can't be told, so none are blamed on the change.
  if (!previous) return [];
  const known = new Map<string, number>();
  earlier.forEach(({ path }, index) => {
    for (const problem of errorsOf(previous[index])) {
      const key = `${path} ${keyOf(problem)}`;
      known.set(key, (known.get(key) ?? 0) + 1);
    }
  });

  return failing.flatMap(({ path, errors }) =>
    errors.flatMap((problem) => {
      const key = `${path} ${keyOf(problem)}`;
      const left = known.get(key) ?? 0;
      if (left > 0) {
        known.set(key, left - 1);
        return [];
      }
      const { line, column, message, rule } = problem;
      return [{ path, line, column, message, rule }];
    }),
  );
};

/** The errors as the agent and the work log read them. */
export const describeLintErrors = (errors: LintError[]) =>
  [
    ...errors
      .slice(0, MAX_LISTED)
      .map(
        ({ path, line, column, message, rule }) =>
          `${path}:${line}:${column} eslint ${rule}: ${cutText(message.replace(/\s*\n\s*/g, " "), 0, 500)}`,
      ),
    errors.length > MAX_LISTED && `… and ${errors.length - MAX_LISTED} more`,
  ]
    .filter(Boolean)
    .join("\n");
