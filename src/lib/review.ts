/**
 * Per-hunk review of an agent run, shared by the server and the editor.
 *
 * A run's changes are the hunks between the file before the run and the
 * file when the run finished. Both texts are fixed, so a hunk keeps its id
 * however the file changes later. Where each hunk sits in the file now, and
 * whether it was undone, is worked out from the current text: edits the user
 * makes after the run are not agent changes and never become hunks.
 */
import { textKey } from "../features/folder-sync/lib/hash";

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

/**
 * Changes whenever the diff between two texts does, so a reader's "viewed"
 * mark goes with it. No text means there is no file on that side; `blob` is
 * what tells one image from another.
 */
export const diffVersion = (
  before: string | null | undefined,
  final: string | null | undefined,
  blob = "",
) =>
  [
    ...[before, final].map((text) =>
      typeof text === "string" ? textKey(text) : "none",
    ),
    blob,
  ].join("|");

/** Line ranges overlap. An empty range (a pure insertion point) touches its edges. */
const overlaps = (aFrom: number, aTo: number, bFrom: number, bTo: number) =>
  aFrom === aTo || bFrom === bTo
    ? aFrom <= bTo && bFrom <= aTo
    : aFrom < bTo && bFrom < aTo;

const sameLines = (a: string[], b: string[]) =>
  a.length === b.length && a.every((line, i) => line === b[i]);

/** Net lines added by a set of edits. */
const growth = (edits: DiffHunk[]) =>
  edits.reduce(
    (sum, edit) => sum + edit.newLines.length - edit.oldLines.length,
    0,
  );

/** Lines inserted or removed by edits wholly above a hunk that starts at `from`. */
const computeShift = (edits: DiffHunk[], touching: DiffHunk[], from: number) =>
  growth(
    edits.filter(
      (edit) =>
        !touching.includes(edit) &&
        edit.oldStart + edit.oldLines.length <= from,
    ),
  );

/**
 * Judges a hunk that the user's edits touch: put back to how it was before
 * the run ("undone"), or changed some other way ("edited", or "kept").
 */
const classifyTouched = (
  hunk: DiffHunk,
  touching: DiffHunk[],
  shift: number,
  finalLines: string[],
  currentLines: string[],
  kept: boolean,
): Pick<AgentHunk, "state" | "at" | "current"> => {
  const from = hunk.newStart;
  const to = from + hunk.newLines.length;
  // The stretch of text this hunk and the edits touching it cover.
  const start = Math.min(from, ...touching.map((edit) => edit.oldStart));
  const end = Math.max(
    to,
    ...touching.map((edit) => edit.oldStart + edit.oldLines.length),
  );
  const currentStart = start + shift;
  const now = currentLines.slice(currentStart, end + shift + growth(touching));
  const undone = [
    ...finalLines.slice(start, from),
    ...hunk.oldLines,
    ...finalLines.slice(to, end),
  ];
  // Lines beside the hunk may have changed as well: then the edit covers both,
  // and only the hunk's own lines have to be back.
  const ownFrom = from - start;
  const isBack =
    hunk.oldLines.length > 0 &&
    now.length === undone.length &&
    sameLines(
      now.slice(ownFrom, ownFrom + hunk.oldLines.length),
      hunk.oldLines,
    );
  if (isBack || sameLines(now, undone)) {
    return {
      state: "undone",
      at: currentStart + ownFrom,
      current: hunk.oldLines,
    };
  }
  return { state: kept ? "kept" : "edited", at: currentStart, current: now };
};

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
    const shift = computeShift(edits, touching, from);
    const base = {
      id: hunk.index,
      before: hunk.oldLines,
      after: hunk.newLines,
    };
    const isKept = keptIds.has(hunk.index);

    if (touching.length === 0) {
      return {
        ...base,
        state: isKept ? "kept" : "pending",
        at: from + shift,
        current: hunk.newLines,
      };
    }
    return {
      ...base,
      ...classifyTouched(
        hunk,
        touching,
        shift,
        finalLines,
        currentLines,
        isKept,
      ),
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
  let undone = 0;
  for (const hunk of pending) {
    // Same guard as `undoInText`: a hunk that no longer sits where it was
    // placed is skipped, not spliced into the wrong lines.
    if (
      !sameLines(
        lines.slice(hunk.at, hunk.at + hunk.current.length),
        hunk.current,
      )
    ) {
      continue;
    }
    lines.splice(hunk.at, hunk.current.length, ...hunk.before);
    undone++;
  }
  return {
    text: restoreLineEndings(current, lines.join("\n"), before),
    undone,
  };
};
