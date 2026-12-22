import { diffLines, toHunks, type DiffHunk } from "./diff";

/**
 * Line-based three-way merge, for two people (or a person and the agent)
 * changing one file at the same time. Lines keep their own endings: a CRLF
 * file's lines end in "\r".
 */

const lines = (text: string) => text.split("\n");
const hunksOf = (before: string[], after: string[]) =>
  toHunks(diffLines(before, after));

const endOf = (hunk: DiffHunk) => hunk.oldStart + hunk.oldLines.length;

/** `base` lines `from`–`to` with the side's changes made to them. */
const sideOf = (
  base: string[],
  from: number,
  to: number,
  hunks: DiffHunk[],
) => {
  const result: string[] = [];
  let at = from;
  for (const hunk of hunks) {
    result.push(...base.slice(at, hunk.oldStart), ...hunk.newLines);
    at = endOf(hunk);
  }
  result.push(...base.slice(at, to));
  return result;
};

/**
 * `mine` with the changes `theirs` made to `base` since. Where both changed
 * the same lines mine stay; where both only added lines, both are kept.
 */
export const mergeTexts = (base: string, mine: string, theirs: string) => {
  if (theirs === base || theirs === mine) return mine;
  if (mine === base) return theirs;

  const baseLines = lines(base);
  const left = hunksOf(baseLines, lines(mine));
  const right = hunksOf(baseLines, lines(theirs));
  const result: string[] = [];
  let at = 0;

  while (left.length > 0 || right.length > 0) {
    const from = Math.min(
      left[0]?.oldStart ?? Infinity,
      right[0]?.oldStart ?? Infinity,
    );
    let to = from;
    const group = { left: [] as DiffHunk[], right: [] as DiffHunk[] };
    // Everything that starts in the region grows it, until nothing does.
    const take = (side: "left" | "right", queue: DiffHunk[]) => {
      const [next] = queue;
      if (!next || (next.oldStart >= to && next.oldStart !== from)) {
        return false;
      }
      queue.shift();
      group[side].push(next);
      to = Math.max(to, endOf(next));
      return true;
    };
    while (take("left", left) || take("right", right));

    const ours = sideOf(baseLines, from, to, group.left);
    const others = sideOf(baseLines, from, to, group.right);
    result.push(...baseLines.slice(at, from));
    if (group.left.length === 0) result.push(...others);
    else if (group.right.length === 0) result.push(...ours);
    else if (to === from && ours.join("\n") !== others.join("\n")) {
      result.push(...others, ...ours);
    } else result.push(...ours);
    at = to;
  }
  result.push(...baseLines.slice(at));
  return result.join("\n");
};

export interface TextChange {
  from: number;
  to: number;
  insert: string;
}

/**
 * The edits that turn `before` into `after`, as small as they get, so an
 * editor applying them keeps its cursor and scroll position.
 */
export const textChanges = (before: string, after: string): TextChange[] => {
  const oldLines = lines(before);
  const starts = [0];
  for (const line of oldLines) {
    starts.push(starts[starts.length - 1] + line.length + 1);
  }
  return hunksOf(oldLines, lines(after)).map((hunk) => {
    let from = starts[hunk.oldStart];
    let to = starts[endOf(hunk)];
    let insert = hunk.newLines.map((line) => `${line}\n`).join("");
    if (to > before.length) {
      // The last line has no line break of its own.
      to = before.length;
      insert = insert.slice(0, -1);
      if (from > before.length) {
        from = before.length;
        insert = `\n${insert}`;
      } else if (hunk.newLines.length === 0) from = Math.max(from - 1, 0);
    }
    // Only the part of the lines that differs.
    while (from < to && insert && before[from] === insert[0]) {
      from++;
      insert = insert.slice(1);
    }
    while (from < to && insert && before[to - 1] === insert.at(-1)) {
      to--;
      insert = insert.slice(0, -1);
    }
    return { from, to, insert };
  });
};
