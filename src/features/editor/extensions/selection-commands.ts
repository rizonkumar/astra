import { selectParentSyntax } from "@codemirror/commands";
import {
  foldAll as foldEvery,
  foldedRanges,
  forceParsing,
} from "@codemirror/language";
import { SearchCursor } from "@codemirror/search";
import {
  EditorSelection,
  StateEffect,
  StateField,
  type EditorState,
  type Transaction,
} from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

interface Target {
  state: EditorState;
  dispatch: (tr: Transaction) => void;
}

/** More cursors than this make each key press slow. */
const MAX_OCCURRENCES = 5_000;
/** How long folding may wait for the rest of a long file to be read. */
const PARSE_MS = 500;

/**
 * Selects every place the selected text is in, or every use of the word at
 * the cursor. Says what kept it from doing so, or null when it worked.
 */
export const selectAllOccurrences = ({
  state,
  dispatch,
}: Target): "nothing" | "tooMany" | null => {
  const { main } = state.selection;
  const word = main.empty ? state.wordAt(main.head) : null;
  const { from, to } = word ?? main;
  if (from === to) return "nothing";
  const ranges = [];
  let index = 0;
  const cursor = new SearchCursor(state.doc, state.sliceDoc(from, to));
  for (const match of cursor) {
    // "id" is not in "width": a word at the cursor means the whole word.
    if (word) {
      const at = state.wordAt(match.from);
      if (at?.from !== match.from || at.to !== match.to) continue;
    }
    if (match.from === from) index = ranges.length;
    ranges.push(EditorSelection.range(match.from, match.to));
    if (ranges.length > MAX_OCCURRENCES) return "tooMany";
  }
  dispatch(
    state.update({
      selection: EditorSelection.create(ranges, index),
      userEvent: "select.search.matches",
    }),
  );
  return null;
};

const setExpanded = StateEffect.define<EditorSelection[]>();

/** The selections "Expand selection" came from, for the way back. */
export const expandedSelections = StateField.define<EditorSelection[]>({
  create: () => [],
  update: (value, tr) => {
    for (const effect of tr.effects) {
      if (effect.is(setExpanded)) return effect.value;
    }
    return value.length > 0 && (tr.docChanged || tr.selection) ? [] : value;
  },
});

/** The word, line or file around the selection, where no syntax is known. */
const widerText = (state: EditorState) => {
  const { from, to } = state.selection.main;
  const line = state.doc.lineAt(from);
  const indent = /^\s*/.exec(line.text)![0].length;
  const steps = [
    state.wordAt(state.selection.main.head),
    { from: line.from + indent, to: line.to },
    { from: 0, to: state.doc.length },
  ];
  const wider = steps.find(
    (step) =>
      step &&
      step.from <= from &&
      step.to >= to &&
      step.to - step.from > to - from,
  );
  return wider && EditorSelection.single(wider.from, wider.to);
};

/** Selects the next bigger piece of code around each cursor. */
export const expandSelection = ({ state, dispatch }: Target) => {
  const step = (selection: EditorSelection) =>
    dispatch(
      state.update({
        selection,
        effects: setExpanded.of([
          ...state.field(expandedSelections),
          state.selection,
        ]),
        scrollIntoView: true,
        userEvent: "select",
      }),
    );
  let syntax: EditorSelection | undefined;
  selectParentSyntax({
    state,
    dispatch: (tr: Transaction) => {
      syntax = tr.newSelection;
    },
  });
  const text = state.selection.ranges.length === 1 ? widerText(state) : null;
  // The smaller step of the two: a word before the whole of a plain file.
  const next =
    syntax &&
    text &&
    text.main.to - text.main.from < syntax.main.to - syntax.main.from &&
    syntax.main.from === 0 &&
    syntax.main.to === state.doc.length
      ? text
      : (syntax ?? text);
  if (!next || next.eq(state.selection)) return false;
  step(next);
  return true;
};

/** Goes back to what was selected before the last "Expand selection". */
export const shrinkSelection = ({ state, dispatch }: Target) => {
  const expanded = state.field(expandedSelections);
  const selection = expanded.at(-1);
  if (!selection) return false;
  dispatch(
    state.update({
      selection,
      effects: setExpanded.of(expanded.slice(0, -1)),
      scrollIntoView: true,
      userEvent: "select",
    }),
  );
  return true;
};

/** Folds every block at the top of the file, and brings the cursor out. */
export const foldAll = (view: EditorView) => {
  forceParsing(view, view.state.doc.length, PARSE_MS);
  if (!foldEvery(view)) return false;
  const { selection } = view.state;
  const folded = foldedRanges(view.state);
  const outside = (pos: number) => {
    let place = pos;
    folded.between(pos, pos, (from, to) => {
      if (from < pos && to > pos) place = Math.min(place, from);
    });
    return place;
  };
  if (
    selection.ranges.some(
      ({ anchor, head }) =>
        outside(anchor) !== anchor || outside(head) !== head,
    )
  ) {
    view.dispatch({
      selection: EditorSelection.create(
        selection.ranges.map(({ anchor, head }) =>
          EditorSelection.range(outside(anchor), outside(head)),
        ),
        selection.mainIndex,
      ),
      scrollIntoView: true,
    });
  }
  return true;
};
