/**
 * Per-hunk review of an agent run, shared by the server and the editor.
 *
 * A run's changes are the hunks between the file before the run and the
 * file when the run finished. Both texts are fixed, so a hunk keeps its id
 * however the file changes later. Where each hunk sits in the file now, and
 * whether it was undone, is worked out from the current text: edits the user
 * makes after the run are not agent changes and never become hunks.
 */
import { hunksBetween, splitLines, type DiffHunk } from "./diff";
import { restoreLineEndings } from "./line-endings";

/**
 * - `pending`: the agent's lines are in the file, not reviewed yet.
 * - `edited`: the user changed the agent's lines since; it can be kept, but
 *   not undone on its own.
 * - `kept` / `undone`: reviewed.
 */
export type AgentHunkState = "pending" | "edited" | "kept" | "undone";

export interface AgentHunk {
  /** Index among the run's hunks; stable for the life of the checkpoint. */
  id: number;
  /** Lines before the run. */
  before: string[];
  /** Lines the agent wrote. */
  after: string[];
  state: AgentHunkState;
  /** 0-based line in the current text where the hunk's lines are now. */
  at: number;
  /** The hunk's lines in the current text now. */
  current: string[];
}

/** The run's hunks: before the run → when it finished. */
export const runHunks = (before: string, final: string) =>
  hunksBetween(before, final);

/** Line ranges overlap. An empty range (a pure insertion point) touches its edges. */
const overlaps = (aFrom: number, aTo: number, bFrom: number, bTo: number) =>
  aFrom === aTo || bFrom === bTo
    ? aFrom <= bTo && bFrom <= aTo
    : aFrom < bTo && bFrom < aTo;

const sameLines = (a: string[], b: string[]) =>
  a.length === b.length && a.every((line, i) => line === b[i]);

/**
 * Places each run hunk in the current text and judges its state. `hunks`
 * come from `runHunks(before, final)`; `kept` are ids the user kept.
 */
export const locateHunks = (
  hunks: DiffHunk[],
  final: string,
  current: string,
  kept: readonly number[],
): AgentHunk[] => {
  if (hunks.length === 0) return [];
  const finalLines = splitLines(final);
  const currentLines = splitLines(current);
  // What the user (or an undo) changed since the run finished.
  const edits = final === current ? [] : hunksBetween(final, current);
  const keptIds = new Set(kept);

  return hunks.map((hunk): AgentHunk => {
    const from = hunk.newStart;
    const to = from + hunk.newLines.length;
    const touching = edits.filter((edit) =>
      overlaps(from, to, edit.oldStart, edit.oldStart + edit.oldLines.length),
    );
    // Lines inserted or removed by edits wholly above this hunk.
    const shift = edits
      .filter(
        (edit) =>
          !touching.includes(edit) &&
          edit.oldStart + edit.oldLines.length <= from,
      )
      .reduce(
        (sum, edit) => sum + edit.newLines.length - edit.oldLines.length,
        0,
      );
    const base = {
      id: hunk.index,
      before: hunk.oldLines,
      after: hunk.newLines,
    };

    if (touching.length === 0) {
      return {
        ...base,
        state: keptIds.has(hunk.index) ? "kept" : "pending",
        at: from + shift,
        current: hunk.newLines,
      };
    }

    // The stretch of text this hunk and the edits touching it cover.
    const start = Math.min(from, ...touching.map((edit) => edit.oldStart));
    const end = Math.max(
      to,
      ...touching.map((edit) => edit.oldStart + edit.oldLines.length),
    );
    const grown = touching.reduce(
      (sum, edit) => sum + edit.newLines.length - edit.oldLines.length,
      0,
    );
    const currentStart = start + shift;
    const now = currentLines.slice(currentStart, end + shift + grown);
    const undone = [
      ...finalLines.slice(start, from),
      ...hunk.oldLines,
      ...finalLines.slice(to, end),
    ];
    if (sameLines(now, undone)) {
      return {
        ...base,
        state: "undone",
        at: currentStart + (from - start),
        current: hunk.oldLines,
      };
    }
    return {
      ...base,
      state: keptIds.has(hunk.index) ? "kept" : "edited",
      at: currentStart,
      current: now,
    };
  });
};

/** Hunks still waiting for a decision. */
export const isOpen = (hunk: AgentHunk) =>
  hunk.state === "pending" || hunk.state === "edited";

export const countHunks = (hunks: AgentHunk[]) => ({
  pending: hunks.filter(isOpen).length,
  kept: hunks.filter((hunk) => hunk.state === "kept").length,
  undone: hunks.filter((hunk) => hunk.state === "undone").length,
});

export const EDITED_MESSAGE =
  "You changed these lines after the agent did, so this change can't be undone on its own. Edit them by hand, or keep it.";

/**
 * `current` with one pending hunk's lines put back as they were before the
 * run; null if the hunk can't be undone. Every line keeps its own ending:
 * lines from before the run (`before`, the file then) take theirs from it.
 */
export const undoInText = (
  current: string,
  hunk: AgentHunk,
  before?: string,
) => {
  if (hunk.state !== "pending") return null;
  const lines = splitLines(current);
  if (
    !sameLines(
      lines.slice(hunk.at, hunk.at + hunk.current.length),
      hunk.current,
    )
  ) {
    return null;
  }
  lines.splice(hunk.at, hunk.current.length, ...hunk.before);
  return restoreLineEndings(current, lines.join("\n"), before);
};

/**
 * `current` with every pending hunk undone (bottom first, so earlier line
 * numbers hold), keeping each line's ending. Edited hunks are left as they
 * are.
 */
export const undoPendingInText = (
  current: string,
  hunks: AgentHunk[],
  before?: string,
) => {
  const lines = splitLines(current);
  const pending = hunks
    .filter((hunk) => hunk.state === "pending")
    .sort((a, b) => b.at - a.at);
  for (const hunk of pending) {
    lines.splice(hunk.at, hunk.current.length, ...hunk.before);
  }
  return {
    text: restoreLineEndings(current, lines.join("\n"), before),
    undone: pending.length,
  };
};
