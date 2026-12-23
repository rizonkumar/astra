/**
 * Staging single changes. Texts are cut into lines that keep their own line
 * break, so staging one change and joining the lines back gives the exact
 * bytes: CRLF, mixed endings and a missing last newline all survive. The diff
 * and hunks are the ones agent review uses (`@/lib/diff`).
 */
import {
  diffLines,
  spliceLines,
  toHunks,
  type DiffHunk,
  type DiffLine,
} from "@/lib/diff";

/** Past this many lines a file is only staged whole. */
export const MAX_HUNK_LINES = 20_000;

const CONTEXT = 3;

/** Lines with their line breaks; joined with "" they are the text again. */
export const rawLines = (text: string) => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];

export interface FileHunk extends DiffHunk {
  /** The change with a few unchanged lines around it. */
  rows: DiffLine[];
}

/** The changes from `before` to `after`, or null when there are too many lines. */
export const fileHunks = (before: string, after: string): FileHunk[] | null => {
  const a = rawLines(before);
  const b = rawLines(after);
  if (a.length > MAX_HUNK_LINES || b.length > MAX_HUNK_LINES) return null;
  const lines = diffLines(a, b);
  return toHunks(lines).map((hunk) => {
    let from = hunk.firstRow;
    while (from > 0 && hunk.firstRow - from < CONTEXT) {
      if (lines[from - 1].type !== "context") break;
      from--;
    }
    let to = hunk.lastRow;
    while (to < lines.length - 1 && to - hunk.lastRow < CONTEXT) {
      if (lines[to + 1].type !== "context") break;
      to++;
    }
    return { ...hunk, rows: lines.slice(from, to + 1) };
  });
};

/** `index` with one change of `index → working` staged, or null if it moved on. */
export const stageHunk = (index: string, hunk: DiffHunk) =>
  spliceLines(
    rawLines(index),
    hunk.oldStart,
    hunk.oldLines,
    hunk.newLines,
  )?.join("") ?? null;

/** `index` with one change of `base → index` taken out again, or null if it moved on. */
export const unstageHunk = (index: string, hunk: DiffHunk) =>
  spliceLines(
    rawLines(index),
    hunk.newStart,
    hunk.newLines,
    hunk.oldLines,
  )?.join("") ?? null;

/** A raw line as it is shown, with what is unusual about its ending. */
export const showLine = (raw: string) => {
  if (!raw.endsWith("\n")) return { text: raw, ending: "none" as const };
  if (raw.endsWith("\r\n")) {
    return { text: raw.slice(0, -2), ending: "crlf" as const };
  }
  return { text: raw.slice(0, -1), ending: "lf" as const };
};
