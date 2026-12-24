import { invertedEffects } from "@codemirror/commands";
import {
  Compartment,
  EditorState,
  RangeSet,
  RangeSetBuilder,
  StateEffect,
  StateField,
  type ChangeSet,
  type Extension,
  type Text,
} from "@codemirror/state";
import {
  EditorView,
  gutter,
  gutterLineClass,
  GutterMarker,
} from "@codemirror/view";

import { bookmarkAt, type Bookmark } from "../lib/bookmarks";

/** Where the marked lines start, in order. */
type Positions = readonly number[];

const setPositions = StateEffect.define<Positions>();
/** Undoing an edit that removed marked lines brings their marks back. */
const restorePositions = StateEffect.define<Positions>({
  map: (positions, changes) =>
    positions.map((position) => changes.mapPos(position, 1)),
});

const lineStarts = (doc: Text, positions: Positions): Positions =>
  [
    ...new Set(
      positions.map((at) => doc.lineAt(Math.min(at, doc.length)).from),
    ),
  ].sort((a, b) => a - b);

/** Where a line with this text was put in, nearest to `near`. */
const insertedLine = (changes: ChangeSet, text: string, near: number) => {
  let best: number | null = null;
  if (!text.trim()) return best;
  changes.iterChanges((_fromA, _toA, fromB, _toB, inserted) => {
    let at = fromB;
    for (let number = 1; number <= inserted.lines; number++) {
      const line = inserted.line(number).text;
      if (
        line === text &&
        (best === null || Math.abs(at - near) < Math.abs(best - near))
      ) {
        best = at;
      }
      at += line.length + 1;
    }
  });
  return best;
};

/**
 * Where a marked line is after an edit; null when the edit removed it. A line
 * that moved keeps its mark, and so does one that was rewritten in place.
 */
const mapPosition = (position: number, changes: ChangeSet, before: Text) => {
  const line = before.lineAt(position);
  let removed = null as {
    from: number;
    inserted: Text;
    fromB: number;
  } | null;
  changes.iterChanges((fromA, toA, fromB, _toB, inserted) => {
    const whole = fromA <= line.from && toA >= line.to;
    // With a line break, or the line only lost its text.
    if (whole && (toA > line.to || fromA < line.from)) {
      removed = { from: fromA, inserted, fromB };
    }
  });
  if (!removed) return changes.mapPos(position, 1);
  const { from, inserted, fromB } = removed;
  const moved = insertedLine(changes, line.text, changes.mapPos(position));
  if (moved !== null) return moved;
  // Rewritten along with its neighbours: the line now in its place.
  const offset = line.number - before.lineAt(from).number;
  if (offset >= inserted.lines) return null;
  const now = inserted.line(offset + 1);
  return now.text.trim() ? fromB + now.from : null;
};

/** Exported for its tests. */
export const mapPositions = (
  positions: Positions,
  changes: ChangeSet,
  before: Text,
  after: Text,
) =>
  lineStarts(
    after,
    positions.flatMap((position) => {
      const at = mapPosition(position, changes, before);
      return at === null ? [] : [at];
    }),
  );

export const bookmarkField = StateField.define<Positions>({
  create: () => [],
  update(positions, tr) {
    let next = positions;
    if (tr.docChanged && next.length > 0) {
      next = mapPositions(next, tr.changes, tr.startState.doc, tr.newDoc);
    }
    for (const effect of tr.effects) {
      if (effect.is(setPositions)) next = lineStarts(tr.newDoc, effect.value);
      if (effect.is(restorePositions)) {
        next = lineStarts(tr.newDoc, [...next, ...effect.value]);
      }
    }
    return next;
  },
});

const restoreOnUndo = invertedEffects.of((tr) => {
  const positions = tr.startState.field(bookmarkField, false);
  if (!positions?.length || !tr.docChanged) return [];
  const { doc } = tr.startState;
  const lost = positions.filter(
    (position) => mapPosition(position, tr.changes, doc) === null,
  );
  return lost.length > 0 ? [restorePositions.of(lost)] : [];
});

const isMarked = (state: EditorState, position: number) =>
  state.field(bookmarkField, false)?.includes(position) ?? false;

class LineClass extends GutterMarker {
  elementClass = "cm-bookmarked";
}
const lineClass = new LineClass();

const lineClasses = gutterLineClass.compute([bookmarkField], (state) => {
  const builder = new RangeSetBuilder<GutterMarker>();
  for (const at of state.field(bookmarkField)) builder.add(at, at, lineClass);
  return builder.finish();
});

/** The marks as they are kept. */
export const readMarks = (state: EditorState): Bookmark[] => {
  const { doc } = state;
  return (state.field(bookmarkField, false) ?? []).map((at) =>
    bookmarkAt(doc.lineAt(at).number, doc.lines, (line) => doc.line(line).text),
  );
};

/** The effect that marks these 1-based lines of `doc` and no others. */
export const setMarks = (doc: Text, lines: readonly number[]) =>
  setPositions.of(
    lines.map((line) => doc.line(Math.min(Math.max(line, 1), doc.lines)).from),
  );

const toggleAt = (view: EditorView, position: number) => {
  const positions = view.state.field(bookmarkField, false);
  if (!positions) return;
  const { from, number } = view.state.doc.lineAt(position);
  const marked = positions.includes(from);
  view.dispatch({
    effects: [
      setPositions.of(
        marked ? positions.filter((at) => at !== from) : [...positions, from],
      ),
      EditorView.announce.of(
        `Bookmark ${marked ? "removed from" : "added to"} line ${number}`,
      ),
    ],
  });
};

/** Marks the cursor's line, or takes its mark away. */
export const toggleBookmark = (view: EditorView) =>
  toggleAt(view, view.state.selection.main.head);

export const isCursorLineMarked = ({ state }: EditorView) =>
  isMarked(state, state.doc.lineAt(state.selection.main.head).from);

/** For the line numbers: a click on one marks its line. */
export const toggleOnClick = {
  // Keeps the focus where it is.
  mousedown: () => true,
  click: (view: EditorView, line: { from: number }, event: Event) => {
    const { button, shiftKey, altKey } = event as MouseEvent;
    if (button !== 0 || shiftKey || altKey) return false;
    toggleAt(view, line.from);
    return true;
  },
};

class Glyph extends GutterMarker {
  toDOM() {
    const glyph = document.createElement("span");
    glyph.className = "cm-bookmark";
    return glyph;
  }
}
const glyph = new Glyph();

/** Shows the marks when there are no line numbers to show them on. */
export const bookmarkGutter: Extension = gutter({
  class: "cm-bookmark-gutter",
  markers: ({ state }) => {
    const positions = state.field(bookmarkField, false) ?? [];
    return RangeSet.of(positions.map((at) => glyph.range(at)));
  },
  domEventHandlers: toggleOnClick,
});

const SHAPE = {
  content: "''",
  width: "7px",
  height: "10px",
  clipPath: "polygon(0 0, 100% 0, 100% 100%, 50% 70%, 0 100%)",
  backgroundColor: "var(--foreground)",
};

/** This editor's own numbers, not those of code peeked at inside it. */
const NUMBER =
  "& > .cm-scroller > .cm-gutters .cm-lineNumbers .cm-gutterElement";

const theme = EditorView.theme({
  // In the space the numbers leave on their left, so nothing shifts.
  [NUMBER]: { position: "relative", cursor: "pointer" },
  [`${NUMBER}::before`]: {
    ...SHAPE,
    position: "absolute",
    left: "3px",
    top: "calc(0.5lh - 5px)",
    opacity: "0",
  },
  [`${NUMBER}.cm-bookmarked::before`]: { opacity: "1" },
  "@media (hover: hover)": {
    [`${NUMBER}:not(.cm-bookmarked):hover::before`]: { opacity: "0.3" },
  },
  ".cm-bookmark": {
    display: "flex",
    alignItems: "center",
    height: "100%",
    maxHeight: "1lh",
    paddingInline: "3px",
    cursor: "pointer",
  },
  ".cm-bookmark::before": SHAPE,
});

/** Holds the marks; filled in once the editor knows whose they are. */
export const bookmarkCompartment = new Compartment();

export const bookmarks = (onChange: (view: EditorView) => void): Extension => [
  bookmarkField,
  restoreOnUndo,
  lineClasses,
  theme,
  EditorView.updateListener.of((update) => {
    if (
      update.docChanged ||
      update.state.field(bookmarkField, false) !==
        update.startState.field(bookmarkField, false)
    ) {
      onChange(update.view);
    }
  }),
];
