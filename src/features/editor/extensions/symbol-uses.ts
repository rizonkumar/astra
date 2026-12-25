import { syntaxTree } from "@codemirror/language";
import { SearchCursor } from "@codemirror/search";
import {
  Facet,
  StateEffect,
  StateField,
  type EditorState,
  type Extension,
  type Range,
} from "@codemirror/state";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  type DecorationSet,
} from "@codemirror/view";

export interface SymbolUse {
  from: number;
  to: number;
  /** The symbol gets its value here. */
  write?: boolean;
}

type Lookup = (
  state: EditorState,
  position: number,
) => Promise<SymbolUse[] | null>;

/**
 * Finds a symbol's uses by its scope. Without one (other languages, or code
 * intelligence is off) every whole word of the same text in view is marked.
 */
export const symbolLookup = Facet.define<Lookup, Lookup | null>({
  combine: (found) => found[0] ?? null,
});

const DELAY_MS = 250;
const MAX_USES = 1_000;
/** Names, as opposed to keywords, text and comments. */
const NAME_NODE =
  /^(?:(?:Variable|Property|Type)(?:Name|Definition)|ClassName|IdName|KeyframeName|variable.*|def|type|property.*|qualifier)$/;

/** Every use of the name at `position` within `ranges`, by its text alone. */
export const wordUses = (
  state: EditorState,
  position: number,
  ranges: readonly { from: number; to: number }[],
): SymbolUse[] => {
  const word = state.wordAt(position);
  if (!word || word.to - word.from < 2) return [];
  const tree = syntaxTree(state);
  const isName = (from: number) => {
    const node = tree.resolveInner(from, 1);
    // A stylesheet's properties are CSS's own words, not names.
    return NAME_NODE.test(node.name) && node.parent?.name !== "Declaration";
  };
  if (!isName(word.from)) return [];
  const uses: SymbolUse[] = [];
  const text = state.sliceDoc(word.from, word.to);
  for (const { from, to } of ranges) {
    for (const match of new SearchCursor(state.doc, text, from, to)) {
      const at = state.wordAt(match.from);
      if (at?.from !== match.from || at.to !== match.to) continue;
      if (!isName(match.from)) continue;
      uses.push({ from: match.from, to: match.to });
      if (uses.length >= MAX_USES) return uses;
    }
  }
  return uses;
};

const setUses = StateEffect.define<SymbolUse[]>();

const useMark = Decoration.mark({ class: "cm-symbol-use" });
const writeMark = Decoration.mark({
  class: "cm-symbol-use cm-symbol-use-write",
});

const touches = (marks: DecorationSet, position: number) => {
  let found = false;
  marks.between(position, position, () => {
    found = true;
    return false;
  });
  return found;
};

const marksOf = (uses: SymbolUse[], length: number) =>
  Decoration.set(
    uses
      .filter(({ from, to }) => from < to && to <= length)
      .map(({ from, to, write }): Range<Decoration> =>
        (write ? writeMark : useMark).range(from, to),
      ),
    true,
  );

export const symbolUses = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update: (marks, tr) => {
    for (const effect of tr.effects) {
      if (effect.is(setUses)) return marksOf(effect.value, tr.newDoc.length);
    }
    if (marks.size === 0 || (!tr.docChanged && !tr.selection)) return marks;
    const { main, ranges } = tr.newSelection;
    const mapped = tr.docChanged ? marks.map(tr.changes) : marks;
    // They stay while the cursor is in the same name, so nothing flickers.
    return ranges.length === 1 && main.empty && touches(mapped, main.head)
      ? mapped
      : Decoration.none;
  },
  provide: (field) => EditorView.decorations.from(field),
});

const finder = ViewPlugin.define((view) => {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let gone = false;
  const find = async () => {
    const { state } = view;
    const { main, ranges } = state.selection;
    const current = state.field(symbolUses);
    let uses: SymbolUse[] | null = [];
    if (ranges.length === 1 && main.empty && state.wordAt(main.head)) {
      const lookup = state.facet(symbolLookup);
      uses = lookup
        ? await lookup(state, main.head)
        : wordUses(state, main.head, view.visibleRanges);
    }
    if (gone || !uses) return;
    if (view.state.doc !== state.doc) return;
    if (!view.state.selection.eq(state.selection)) return;
    // A name that is used once has nothing to point at.
    if (uses.length < 2) uses = [];
    if (uses.length === 0 && current.size === 0) return;
    view.dispatch({ effects: setUses.of(uses) });
  };
  const schedule = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void find(), DELAY_MS);
  };
  return {
    update: (update) => {
      const scrolled =
        update.viewportChanged && !update.state.facet(symbolLookup);
      if (update.docChanged || update.selectionSet || scrolled) schedule();
    },
    destroy: () => {
      gone = true;
      if (timer) clearTimeout(timer);
    },
  };
});

/** Quietly marks the other uses of the symbol the cursor rests on. */
export const highlightUses: Extension = [symbolUses, finder];
