import {
  ChangeSet,
  type EditorState,
  type Text,
  type TransactionSpec,
} from "@codemirror/state";

import { textChanges } from "@/lib/merge";

/** What is compared with the clipboard, as the editor had it then. */
export interface Compared {
  /** The whole file, as nothing was selected. */
  whole: boolean;
  from: number;
  to: number;
  text: string;
  readOnly: boolean;
  /** The file at that moment, to find the text again after other edits. */
  doc: Text;
}

/** The editor's text has \n line breaks only. */
export const lineFeeds = (text: string) => text.replace(/\r\n?/g, "\n");

/** The selection, or the file without one. */
export const readCompared = ({
  doc,
  selection: { main },
  readOnly,
}: EditorState): Compared => {
  const whole = main.empty;
  const from = whole ? 0 : main.from;
  const to = whole ? doc.length : main.to;
  return {
    whole,
    from,
    to,
    text: doc.sliceString(from, to),
    readOnly,
    doc,
  };
};

/** Where the compared text is now, or null when it was changed itself. */
const findAgain = ({ doc: now }: EditorState, compared: Compared) => {
  const { doc, whole, from, to, text } = compared;
  if (now.eq(doc)) return { from, to };
  // Someone's edit elsewhere moves a selection; a file is never the same.
  if (whole) return null;
  const changes = ChangeSet.of(
    textChanges(doc.toString(), now.toString()),
    doc.length,
  );
  // Text put in right before or after it stays out of it.
  const start = changes.mapPos(from, 1);
  const end = changes.mapPos(to, -1);
  return end >= start && now.sliceString(start, end) === text
    ? { from: start, to: end }
    : null;
};

/**
 * The edit that puts `text` in place of what was compared, wherever that is
 * by now. Null when it changed since, or can't be edited any more.
 */
export const replaceCompared = (
  state: EditorState,
  compared: Compared,
  text: string,
): TransactionSpec | null => {
  if (state.readOnly) return null;
  const place = findAgain(state, compared);
  if (!place) return null;
  return {
    changes: { ...place, insert: text },
    scrollIntoView: true,
    userEvent: "input.paste",
  };
};
