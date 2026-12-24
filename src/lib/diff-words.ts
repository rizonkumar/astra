/**
 * What changed inside changed lines. The removed and added lines of a change
 * are paired by how much they share, and each pair is compared word by word.
 * Everything here is bounded: long lines, large changes and huge diffs give
 * fewer marks, never a slow page.
 */
import { diffLines, type DiffLine, type DiffRow } from "./diff";

/** A piece of a line, from one character up to another. */
export type Mark = readonly [from: number, to: number];

export interface LineChanges {
  /** The pieces that changed; lines without any have no entry. */
  marks: Map<DiffLine, Mark[]>;
  /** Each paired removed line with the added line that took its place. */
  pairs: Map<DiffLine, DiffLine>;
}

/** Past this a line is likely minified or data; marks wouldn't help. */
const MAX_LINE_CHARS = 1000;
/** Removed × added lines that are all compared with each other. */
const MAX_PAIR_CELLS = 2500;
/** How much two lines must share to count as one line that was edited. */
const MIN_ALIKE = 0.5;
/** Rough steps spent on one diff before the rest goes without marks. */
const MAX_WORK = 3_000_000;

/** Words, runs of spaces, and every other character by itself. */
const TOKEN = /[\p{L}\p{N}\p{M}_$]+|\s+|[^\s][\p{M}\u200d\ufe0f]*/gu;

const isSpace = (token: string) => token.trim() === "";

const tokensOf = (text: string) => text.match(TOKEN) ?? [];

interface Words {
  /** How often each word is in the line, spaces left out. */
  counts: Map<string, number>;
  /** Characters of all of them. */
  size: number;
}

const wordsOf = (text: string): Words => {
  const counts = new Map<string, number>();
  let size = 0;
  if (text.length > MAX_LINE_CHARS) return { counts, size };
  for (const token of tokensOf(text)) {
    if (isSpace(token)) continue;
    counts.set(token, (counts.get(token) ?? 0) + 1);
    size += token.length;
  }
  return { counts, size };
};

/** From 0 (nothing in common) to 1 (the same words). */
const alike = (a: Words, b: Words) => {
  if (a.size === 0 || b.size === 0) return 0;
  const [few, many] = a.counts.size < b.counts.size ? [a, b] : [b, a];
  let shared = 0;
  for (const [word, count] of few.counts) {
    shared += word.length * Math.min(count, many.counts.get(word) ?? 0);
  }
  return (2 * shared) / (a.size + b.size);
};

/** Pairs in order, so that together they share the most. */
const pairUp = (removed: Words[], added: Words[]): [number, number][] => {
  const rows = removed.length;
  const columns = added.length;
  if (rows * columns > MAX_PAIR_CELLS) {
    // Too many to compare them all: only an even swap says who belongs to whom.
    if (rows !== columns) return [];
    return removed.flatMap((words, index): [number, number][] =>
      alike(words, added[index]) >= MIN_ALIKE ? [[index, index]] : [],
    );
  }
  const width = columns + 1;
  /** Most that can be shared from this pair of lines on. */
  const best = new Float64Array((rows + 1) * width);
  const scores = new Float64Array(rows * columns);
  for (let r = rows - 1; r >= 0; r--) {
    for (let c = columns - 1; c >= 0; c--) {
      const score = alike(removed[r], added[c]);
      scores[r * columns + c] = score;
      const paired =
        score >= MIN_ALIKE ? score + best[(r + 1) * width + c + 1] : 0;
      best[r * width + c] = Math.max(
        paired,
        best[(r + 1) * width + c],
        best[r * width + c + 1],
      );
    }
  }
  const pairs: [number, number][] = [];
  let r = 0;
  let c = 0;
  while (r < rows && c < columns) {
    const score = scores[r * columns + c];
    const here = best[r * width + c];
    if (score >= MIN_ALIKE && here === score + best[(r + 1) * width + c + 1]) {
      pairs.push([r++, c++]);
    } else if (here === best[(r + 1) * width + c]) r++;
    else c++;
  }
  return pairs;
};

/** Changed tokens as pieces of the line; only spaces between two join them. */
const toMarks = (tokens: { text: string; changed: boolean }[]): Mark[] => {
  const marks: [number, number][] = [];
  let at = 0;
  let joins = false;
  for (const { text, changed } of tokens) {
    const end = at + text.length;
    if (changed) {
      const last = marks.at(-1);
      if (last && joins) last[1] = end;
      else marks.push([at, end]);
      joins = true;
    } else if (!isSpace(text)) joins = false;
    at = end;
  }
  return marks;
};

/** Whether the marks leave no word of the line unmarked. */
const coverAll = (text: string, marks: Mark[]) => {
  let rest = "";
  let at = 0;
  for (const [from, to] of marks) {
    rest += text.slice(at, from);
    at = to;
  }
  return isSpace(rest + text.slice(at));
};

/** What changed between two versions of one line, and what it took to find. */
const compareLines = (before: string, after: string) => {
  const tokens = diffLines(tokensOf(before), tokensOf(after));
  const side = (skip: "add" | "del") =>
    toMarks(
      tokens
        .filter(({ type }) => type !== skip)
        .map(({ type, text }) => ({ text, changed: type !== "context" })),
    );
  const marks = { before: side("add"), after: side("del") };
  const changed = tokens.filter(({ type }) => type !== "context").length;
  return { marks, work: tokens.length + changed * changed };
};

/**
 * The pairs and marks of a diff's lines. `textOf` is the text a line shows,
 * where that isn't all of it.
 */
export const lineChanges = (
  lines: readonly DiffLine[],
  textOf: (line: DiffLine) => string = ({ text }) => text,
): LineChanges => {
  const marks = new Map<DiffLine, Mark[]>();
  const pairs = new Map<DiffLine, DiffLine>();
  let work = MAX_WORK;

  const compareBlock = (removed: DiffLine[], added: DiffLine[]) => {
    if (removed.length === 0 || added.length === 0 || work <= 0) return;
    const before = removed.map(textOf);
    const after = added.map(textOf);
    const words = [before.map(wordsOf), after.map(wordsOf)] as const;
    const cells = removed.length * added.length;
    const perLine =
      1 +
      words[0]
        .concat(words[1])
        .reduce((most, { counts }) => Math.max(most, counts.size), 0);
    work -=
      (cells > MAX_PAIR_CELLS ? removed.length + added.length : cells) *
      perLine;
    for (const [r, a] of pairUp(...words)) {
      pairs.set(removed[r], added[a]);
      if (work <= 0) continue;
      const found = compareLines(before[r], after[a]);
      work -= found.work;
      // A line that changed as a whole is said by its colour already.
      for (const [line, text, changed] of [
        [removed[r], before[r], found.marks.before],
        [added[a], after[a], found.marks.after],
      ] as const) {
        if (changed.length > 0 && !coverAll(text, changed)) {
          marks.set(line, changed);
        }
      }
    }
  };

  let removed: DiffLine[] = [];
  let added: DiffLine[] = [];
  for (const line of lines) {
    if (line.type === "del") removed.push(line);
    else if (line.type === "add") added.push(line);
    else {
      compareBlock(removed, added);
      removed = [];
      added = [];
    }
  }
  compareBlock(removed, added);
  return { marks, pairs };
};

/** Cuts coloured text where the marks start and end. */
export const splitAtMarks = (
  tokens: readonly (readonly [text: string, className: string | null])[],
  marks: readonly Mark[],
) => {
  const parts: { text: string; className: string | null; marked: boolean }[] =
    [];
  let at = 0;
  let next = 0;
  for (const [text, className] of tokens) {
    const end = at + text.length;
    let from = at;
    while (from < end) {
      while (next < marks.length && marks[next][1] <= from) next++;
      const mark = marks[next];
      const marked = mark !== undefined && mark[0] <= from;
      const to = Math.min(end, mark ? (marked ? mark[1] : mark[0]) : end);
      parts.push({ text: text.slice(from - at, to - at), className, marked });
      from = to;
    }
    at = end;
  }
  return parts;
};

/** A line on one side, with its place among the rows of the unified diff. */
export interface SplitCell {
  line: DiffLine;
  row: number;
}

export type SplitRow =
  | { kind: "gap"; hidden: number }
  | {
      kind: "lines";
      left: SplitCell | null;
      right: SplitCell | null;
      /** On a change's first row: where the change starts in the unified diff. */
      start?: number;
      /** On a change's last row: its last line in the unified diff. */
      end?: DiffLine;
    };

/**
 * The rows of a diff side by side: the old lines left, the new ones right.
 * Paired lines share a row; the others fill up the rows between them.
 */
export const toSplitRows = (
  rows: readonly DiffRow[],
  pairs: LineChanges["pairs"],
): SplitRow[] => {
  const split: SplitRow[] = [];
  let removed: SplitCell[] = [];
  let added: SplitCell[] = [];

  const closeChange = () => {
    if (removed.length === 0 && added.length === 0) return;
    const change: Extract<SplitRow, { kind: "lines" }>[] = [];
    const fill = (left: SplitCell[], right: SplitCell[]) => {
      for (let i = 0; i < Math.max(left.length, right.length); i++) {
        change.push({
          kind: "lines",
          left: left[i] ?? null,
          right: right[i] ?? null,
        });
      }
    };
    const rightOf = new Map(added.map((cell, index) => [cell.line, index]));
    let l = 0;
    let r = 0;
    removed.forEach((cell, index) => {
      const partner = pairs.get(cell.line);
      const at = partner && rightOf.get(partner);
      if (at === undefined || at < r) return;
      fill(removed.slice(l, index), added.slice(r, at));
      change.push({ kind: "lines", left: cell, right: added[at] });
      l = index + 1;
      r = at + 1;
    });
    fill(removed.slice(l), added.slice(r));

    const first = [removed[0], added[0]].filter(Boolean);
    const last = [removed.at(-1), added.at(-1)].filter((cell) => !!cell);
    change[0].start = Math.min(...first.map(({ row }) => row));
    change[change.length - 1].end = last.reduce((a, b) =>
      a.row > b.row ? a : b,
    ).line;
    split.push(...change);
    removed = [];
    added = [];
  };

  rows.forEach((item, row) => {
    if (item.kind === "line" && item.line.type === "del") {
      removed.push({ line: item.line, row });
    } else if (item.kind === "line" && item.line.type === "add") {
      added.push({ line: item.line, row });
    } else {
      closeChange();
      if (item.kind === "gap") split.push(item);
      else {
        const cell = { line: item.line, row };
        split.push({ kind: "lines", left: cell, right: cell });
      }
    }
  });
  closeChange();
  return split;
};

/** Roughly how many columns of a fixed-width font the longest line takes. */
export const longestLine = (rows: readonly DiffRow[]) =>
  rows.reduce((longest, row) => {
    if (row.kind === "gap") return longest;
    const { text } = row.line;
    const tabs = text.split("\t").length - 1;
    const wide = text.match(/[\u0250-\uffff]/g)?.length ?? 0;
    return Math.max(longest, text.length + tabs * 7 + wide);
  }, 0);
