import type { Id } from "../../../../convex/_generated/dataModel";

/** Totalling and sorting the small coverage report. */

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

/** A project file as it was sent to the container, or is now. */
export interface MeasuredFile {
  path: string;
  updatedAt: number;
  content?: string;
}

export const withPlainBreaks = (text: string) => text.replace(/\r\n?/g, "\n");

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
