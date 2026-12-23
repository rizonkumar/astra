import { z } from "zod";

import type { Id } from "../../../../convex/_generated/dataModel";
import { isTestFile } from "./runners";

/** Reading, totalling and sorting the small coverage report. */

export interface Ratio {
  covered: number;
  total: number;
}

/** Which lines ran, as text: "1-4,7". */
export interface CoveredLines {
  covered: string;
  /** Ran, but a branch or statement on them didn't. */
  partial: string;
  missed: string;
}

export interface FileCoverage extends CoveredLines {
  id: Id<"files">;
  path: string;
  /**
   * The text that was measured, with \n line breaks; null when the file
   * changed during the run, so nobody knows which text the lines belong to.
   */
  text: string | null;
  /** The measured version of the file. */
  updatedAt: number;
  lines: Ratio;
  branches: Ratio;
  functions: Ratio;
}

export interface CoverageReport {
  files: FileCoverage[];
  measuredAt: number;
}

const ratio = z
  .tuple([z.number().nonnegative(), z.number().nonnegative()])
  .transform(([covered, total]): Ratio => ({ covered, total }));
const lineList = z.string().regex(/^(?:\d+(?:-\d+)?(?:,|$))*$/);

const schema = z.object({
  files: z.array(
    z.object({
      path: z.string(),
      lines: ratio,
      branches: ratio,
      functions: ratio,
      covered: lineList,
      partial: lineList,
      missed: lineList,
    }),
  ),
});

/** A project file as it was sent to the container, or is now. */
export interface MeasuredFile {
  path: string;
  updatedAt: number;
  content?: string;
}

export const withPlainBreaks = (text: string) => text.replace(/\r\n?/g, "\n");

/**
 * The report's project files, or null when `text` isn't a report. Built
 * files, tests and files with nothing to run are left out. `before` and
 * `after` are the project's files at the start and the end of the run.
 */
export const parseCoverage = (
  text: string,
  before: ReadonlyMap<Id<"files">, MeasuredFile>,
  after: ReadonlyMap<Id<"files">, MeasuredFile>,
): FileCoverage[] | null => {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return null;
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) return null;
  const idByPath = new Map([...before].map(([id, { path }]) => [path, id]));
  return parsed.data.files.flatMap((file) => {
    const id = idByPath.get(file.path);
    const measured = id && before.get(id);
    if (!measured || measured.content === undefined) return [];
    const { content, updatedAt } = measured;
    if (file.lines.total === 0 || isTestFile(file.path)) return [];
    const steady = after.get(id)?.content === content;
    const text = steady ? withPlainBreaks(content) : null;
    return [{ ...file, id, text, updatedAt }];
  });
};

/** "1-4,7" as its first and last lines. */
export const readRanges = (text: string): [number, number][] =>
  text
    .split(",")
    .filter(Boolean)
    .map((part) => {
      const [from, to = from] = part.split("-").map(Number);
      return [from, to];
    });

export const firstLine = (text: string) => readRanges(text)[0]?.[0] ?? null;

export const totalOf = (
  files: FileCoverage[],
  metric: "lines" | "branches" | "functions",
): Ratio => {
  const total = { covered: 0, total: 0 };
  for (const file of files) {
    total.covered += file[metric].covered;
    total.total += file[metric].total;
  }
  return total;
};

const share = ({ covered, total }: Ratio) =>
  total === 0 ? 1 : covered / total;

/** Rounded down, so 100% means every one and 0% means none. */
export const formatPercent = (value: Ratio) => {
  const percent = Math.floor(share(value) * 100);
  return percent === 0 && value.covered > 0 ? "<1%" : `${percent}%`;
};

export const COVERAGE_ORDERS = {
  least: "Least covered first",
  most: "Most covered first",
  name: "By path",
} as const;
export type CoverageOrder = keyof typeof COVERAGE_ORDERS;

/** Equal shares: the file with more lines left to cover comes first. */
export const sortCoverage = (files: FileCoverage[], order: CoverageOrder) => {
  const byPath = (a: FileCoverage, b: FileCoverage) =>
    a.path.localeCompare(b.path);
  if (order === "name") return files.toSorted(byPath);
  const direction = order === "least" ? 1 : -1;
  return files.toSorted(
    (a, b) =>
      direction * (share(a.lines) - share(b.lines)) ||
      b.lines.total - b.lines.covered - (a.lines.total - a.lines.covered) ||
      byPath(a, b),
  );
};

/** Whether `content` is no longer the text that was measured. */
export const isOutdated = (file: FileCoverage, content: string | undefined) =>
  file.text === null ||
  content === undefined ||
  withPlainBreaks(content) !== file.text;
