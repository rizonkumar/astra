/**
 * Line diff (Myers O(ND)) and unified hunks, shared by the agent review
 * panel and file history. Common prefix/suffix are trimmed first; past
 * `MAX_EDITS` the change is shown as a full replacement instead of searching
 * further.
 */

export type DiffLineType = "context" | "add" | "del";

export interface DiffLine {
  type: DiffLineType;
  text: string;
  /** 1-based line number in the old file (context / del). */
  oldNo?: number;
  /** 1-based line number in the new file (context / add). */
  newNo?: number;
}

export type DiffRow =
  { kind: "line"; line: DiffLine } | { kind: "gap"; hidden: number };

const MAX_EDITS = 1500;
const CONTEXT_LINES = 3;

export const splitLines = (text: string | undefined) =>
  text === undefined || text === ""
    ? []
    : text.replace(/\r\n/g, "\n").split("\n");

type Op = { type: DiffLineType; text: string };

/** Shortest edit script between `a` and `b`, or null past `maxEdits`. */
const myers = (a: string[], b: string[], maxEdits: number): Op[] | null => {
  const n = a.length;
  const m = b.length;
  const max = n + m;
  const offset = max + 1;
  const v = new Int32Array(2 * max + 3);
  const trace: Int32Array[] = [];

  for (let d = 0; d <= Math.min(max, maxEdits); d++) {
    for (let k = -d; k <= d; k += 2) {
      let x =
        k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1])
          ? v[offset + k + 1]
          : v[offset + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x++;
        y++;
      }
      v[offset + k] = x;
      if (x >= n && y >= m) {
        trace.push(v.slice(offset - d, offset + d + 1));
        return backtrack(a, b, trace);
      }
    }
    trace.push(v.slice(offset - d, offset + d + 1));
  }
  return null;
};

const backtrack = (a: string[], b: string[], trace: Int32Array[]): Op[] => {
  const ops: Op[] = [];
  let x = a.length;
  let y = b.length;

  for (let d = trace.length - 1; d > 0; d--) {
    const prev = trace[d - 1];
    const at = (k: number) => prev[k + d - 1];
    const k = x - y;
    const down = k === -d || (k !== d && at(k - 1) < at(k + 1));
    const prevK = down ? k + 1 : k - 1;
    const prevX = at(prevK);
    const prevY = prevX - prevK;

    while (x > prevX && y > prevY) {
      ops.push({ type: "context", text: a[--x] });
      y--;
    }
    if (down) ops.push({ type: "add", text: b[--y] });
    else ops.push({ type: "del", text: a[--x] });
  }
  while (x > 0 && y > 0) {
    ops.push({ type: "context", text: a[--x] });
    y--;
  }
  return ops.reverse();
};

/** Every line of the diff, numbered. */
export const diffLines = (before: string[], after: string[]): DiffLine[] => {
  let start = 0;
  while (
    start < before.length &&
    start < after.length &&
    before[start] === after[start]
  ) {
    start++;
  }
  let endBefore = before.length;
  let endAfter = after.length;
  while (
    endBefore > start &&
    endAfter > start &&
    before[endBefore - 1] === after[endAfter - 1]
  ) {
    endBefore--;
    endAfter--;
  }

  const a = before.slice(start, endBefore);
  const b = after.slice(start, endAfter);
  const middle = myers(a, b, MAX_EDITS) ?? [
    ...a.map((text): Op => ({ type: "del", text })),
    ...b.map((text): Op => ({ type: "add", text })),
  ];

  const ops: Op[] = [
    ...before.slice(0, start).map((text): Op => ({ type: "context", text })),
    ...middle,
    ...before.slice(endBefore).map((text): Op => ({ type: "context", text })),
  ];

  let oldNo = 0;
  let newNo = 0;
  return ops.map((op) => {
    if (op.type === "add") return { ...op, newNo: ++newNo };
    if (op.type === "del") return { ...op, oldNo: ++oldNo };
    return { ...op, oldNo: ++oldNo, newNo: ++newNo };
  });
};

/** Changed lines with `context` lines around them; long unchanged runs fold into gaps. */
export const toRows = (
  lines: DiffLine[],
  context = CONTEXT_LINES,
): DiffRow[] => {
  const keep = new Uint8Array(lines.length);
  lines.forEach((line, index) => {
    if (line.type === "context") return;
    const from = Math.max(0, index - context);
    const to = Math.min(lines.length - 1, index + context);
    for (let i = from; i <= to; i++) keep[i] = 1;
  });

  const rows: DiffRow[] = [];
  let hidden = 0;
  lines.forEach((line, index) => {
    if (keep[index]) {
      if (hidden) rows.push({ kind: "gap", hidden });
      hidden = 0;
      rows.push({ kind: "line", line });
    } else {
      hidden++;
    }
  });
  if (hidden) rows.push({ kind: "gap", hidden });
  return rows;
};

export const diffStats = (lines: DiffLine[]) => ({
  added: lines.filter((line) => line.type === "add").length,
  removed: lines.filter((line) => line.type === "del").length,
});
