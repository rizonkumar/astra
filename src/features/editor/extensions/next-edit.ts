import {
  Annotation,
  Prec,
  StateEffect,
  StateField,
  type EditorState,
  type Extension,
} from "@codemirror/state";
import {
  Decoration,
  EditorView,
  keymap,
  ViewPlugin,
  WidgetType,
  type ViewUpdate,
} from "@codemirror/view";

import { TIDY } from "../lib/tidy";
import { h, kbd } from "./dom";

/**
 * Tab-to-jump: after the user renames an identifier (by typing or by accepting
 * a suggestion), the next occurrence of the old name below is offered as the
 * next edit. Tab renames it and moves there, then offers the one after.
 * Purely local: no model call, nothing changes without a keypress.
 */

interface Hint {
  from: number;
  to: number;
  original: string;
  replacement: string;
  /** Line of the target, shown on the cursor line when it is off-screen. */
  line: number;
  offscreen: boolean;
}

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;
const IDLE_MS = 500;
/** How far below the cursor to look for the next occurrence. */
const SEARCH_WINDOW = 200_000;

const setHint = StateEffect.define<Hint | null>();
const applied = Annotation.define<boolean>();

const escapeRegExp = (text: string) =>
  text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The next whole-word `word` at or after `from`, or null. */
const findBelow = (state: EditorState, word: string, from: number) => {
  const text = state.sliceDoc(
    from,
    Math.min(state.doc.length, from + SEARCH_WINDOW),
  );
  const match = new RegExp(`(?<![\\w$])${escapeRegExp(word)}(?![\\w$])`).exec(
    text,
  );
  return match ? from + match.index : null;
};

const buildHint = (
  view: EditorView,
  original: string,
  replacement: string,
  from: number,
): Hint | null => {
  const start = findBelow(view.state, original, from);
  if (start === null) return null;
  const visible = view.visibleRanges;
  const top = visible[0]?.from ?? 0;
  const bottom = visible[visible.length - 1]?.to ?? view.state.doc.length;
  return {
    from: start,
    to: start + original.length,
    original,
    replacement,
    line: view.state.doc.lineAt(start).number,
    offscreen: start < top || start > bottom,
  };
};

class ReplacementWidget extends WidgetType {
  constructor(readonly replacement: string) {
    super();
  }
  eq(other: ReplacementWidget) {
    return other.replacement === this.replacement;
  }
  toDOM() {
    return h(
      "span",
      { className: "cm-next-edit-widget", ariaHidden: "true" },
      h("span", { className: "cm-next-edit-replacement" }, this.replacement),
      kbd("Tab"),
    );
  }
}

class JumpWidget extends WidgetType {
  constructor(readonly line: number) {
    super();
  }
  eq(other: JumpWidget) {
    return other.line === this.line;
  }
  toDOM() {
    return h(
      "span",
      {
        className: "cm-next-edit-widget cm-next-edit-jump",
        ariaHidden: "true",
      },
      kbd("Tab"),
      `to jump to line ${this.line}`,
    );
  }
}

const hintField = StateField.define<Hint | null>({
  create: () => null,
  update(hint, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setHint)) return effect.value;
    }
    if (hint && tr.isUserEvent(TIDY)) {
      return {
        ...hint,
        from: tr.changes.mapPos(hint.from),
        to: tr.changes.mapPos(hint.to),
      };
    }
    return tr.docChanged || tr.selection ? null : hint;
  },
  provide: (field) =>
    EditorView.decorations.compute([field, "selection"], (state) => {
      const hint = state.field(field);
      if (!hint) return Decoration.none;
      const ranges = [
        Decoration.mark({ class: "cm-next-edit-target" }).range(
          hint.from,
          hint.to,
        ),
        Decoration.widget({
          widget: new ReplacementWidget(hint.replacement),
          side: 1,
        }).range(hint.to),
      ];
      if (hint.offscreen) {
        const cursorLine = state.doc.lineAt(state.selection.main.head);
        ranges.push(
          Decoration.widget({
            widget: new JumpWidget(hint.line),
            side: 1,
          }).range(cursorLine.to),
        );
      }
      return Decoration.set(ranges, true);
    }),
});

interface Session {
  /** A position inside the word being edited (mapped through edits). */
  pos: number;
  /** The word as it was before the edit started. */
  original: string;
}

const tracker = ViewPlugin.fromClass(
  class {
    private session: Session | null = null;
    private timer: number | undefined;

    constructor(private readonly view: EditorView) {}

    update(update: ViewUpdate) {
      if (!update.docChanged) return;
      // Spaces at the ends of lines, taken by the autosave.
      if (update.transactions.every((tr) => tr.isUserEvent(TIDY))) {
        if (this.session) {
          this.session.pos = update.changes.mapPos(this.session.pos);
        }
        return;
      }
      const ours = update.transactions.some((tr) => tr.annotation(applied));
      const typed = update.transactions.every(
        (tr) =>
          !tr.docChanged || tr.isUserEvent("input") || tr.isUserEvent("delete"),
      );
      if (ours || !typed) {
        this.reset();
        return;
      }

      for (const tr of update.transactions) {
        if (!tr.docChanged) continue;
        let fromA = -1;
        let toB = -1;
        tr.changes.iterChangedRanges((from, _to, _fromB, to) => {
          if (fromA === -1) {
            fromA = from;
            toB = to;
          }
        });
        const session = this.session;
        const mapped = session ? tr.changes.mapPos(session.pos) : -1;
        const word = session ? tr.state.wordAt(mapped) : null;
        if (session && word && toB >= word.from && fromA <= word.to) {
          this.session = { ...session, pos: mapped };
          continue;
        }
        const before = tr.startState.wordAt(fromA);
        this.session = before
          ? {
              original: tr.startState.sliceDoc(before.from, before.to),
              pos: toB,
            }
          : null;
      }

      window.clearTimeout(this.timer);
      if (this.session) {
        this.timer = window.setTimeout(() => this.offer(), IDLE_MS);
      }
    }

    private offer() {
      const session = this.session;
      const { state } = this.view;
      if (!session || !state.selection.main.empty) return;
      const word = state.wordAt(Math.min(session.pos, state.doc.length));
      if (!word) return;
      const current = state.sliceDoc(word.from, word.to);
      const head = state.selection.main.head;
      if (head < word.from || head > word.to) return;
      if (
        current === session.original ||
        current.startsWith(session.original) ||
        !IDENTIFIER.test(current) ||
        !IDENTIFIER.test(session.original) ||
        session.original.length < 2
      ) {
        return;
      }
      const hint = buildHint(this.view, session.original, current, word.to);
      if (hint) this.view.dispatch({ effects: setHint.of(hint) });
    }

    private reset() {
      window.clearTimeout(this.timer);
      this.session = null;
    }

    destroy() {
      window.clearTimeout(this.timer);
    }
  },
);

const acceptHint = (view: EditorView) => {
  const hint = view.state.field(hintField, false);
  if (!hint) return false;
  const end = hint.from + hint.replacement.length;
  view.dispatch({
    changes: { from: hint.from, to: hint.to, insert: hint.replacement },
    selection: { anchor: end },
    effects: EditorView.scrollIntoView(end, { y: "nearest" }),
    annotations: applied.of(true),
    userEvent: "input.next-edit",
  });
  const next = buildHint(view, hint.original, hint.replacement, end);
  if (next) view.dispatch({ effects: setHint.of(next) });
  return true;
};

const dismissHint = (view: EditorView) => {
  if (!view.state.field(hintField, false)) return false;
  view.dispatch({ effects: setHint.of(null) });
  return true;
};

export const nextEdit: Extension = [
  hintField,
  tracker,
  Prec.high(
    keymap.of([
      { key: "Tab", run: acceptHint },
      { key: "Escape", run: dismissHint },
    ]),
  ),
];
