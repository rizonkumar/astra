import type { Text } from "@codemirror/state";

/**
 * Where a block widget goes when it sits under `line`: before the next line
 * rather than after this one. A block widget right after the line being typed
 * in makes CodeMirror drop that line's break when it reads the edit.
 */
export const blockUnder = (doc: Text, line: { number: number; to: number }) =>
  line.number < doc.lines
    ? { pos: doc.line(line.number + 1).from, side: -1 as const }
    : { pos: line.to, side: 1 as const };
