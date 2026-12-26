import type { ChangeSpec, EditorState } from "@codemirror/state";

export interface TidyRules {
  trimTrailingWhitespace: boolean;
  insertFinalNewline: boolean;
  /** Two spaces at a line's end are a line break in Markdown. */
  keepLineBreaks?: boolean;
}

/** The user event of these edits: made by the editor, not typed. */
export const TIDY = "tidy";

/** Where the spaces at a line's end begin; null when there are none to take. */
const trailingStart = (text: string, keepLineBreaks: boolean) => {
  const kept = text.trimEnd().length;
  if (kept === text.length) return null;
  return keepLineBreaks && kept > 0 && text.slice(kept) === "  " ? null : kept;
};

/**
 * What saving a file changes in it by the project's rules; null for nothing.
 * Lines that hold one of `cursors` stay as they are.
 */
export const tidyChanges = (
  { doc }: EditorState,
  {
    trimTrailingWhitespace,
    insertFinalNewline,
    keepLineBreaks = false,
  }: TidyRules,
  cursors: readonly number[] = [],
): ChangeSpec[] | null => {
  const changes: ChangeSpec[] = [];
  const busy = new Set(cursors.map((at) => doc.lineAt(at).number));
  if (trimTrailingWhitespace) {
    let from = 0;
    let number = 1;
    for (const text of doc.iterLines()) {
      const start = busy.has(number)
        ? null
        : trailingStart(text, keepLineBreaks);
      if (start !== null) {
        changes.push({ from: from + start, to: from + text.length });
      }
      from += text.length + 1;
      number++;
    }
  }
  if (insertFinalNewline) {
    const last = doc.line(doc.lines);
    const left = last.text.trimEnd();
    const emptied =
      trimTrailingWhitespace && !busy.has(last.number) && left === "";
    if (last.length > 0 && !emptied) {
      changes.push({ from: doc.length, insert: "\n" });
    }
  }
  return changes.length > 0 ? changes : null;
};
