/**
 * Inline review of an agent's edits, like Cursor: the editor's text is
 * diffed against the reviewed content ("base": the file before the run plus
 * every hunk already kept). Added lines are tinted with the diff tokens,
 * removed lines show as a block above them, and each hunk carries a small
 * Undo / Keep bar.
 *
 * Keys while a file has changes to review:
 *   ⌘⇧↵ / Ctrl+Shift+Enter       keep the current hunk
 *   ⌘⇧⌫ / Ctrl+Shift+Backspace   undo the current hunk
 *   ⌥↓ / ⌥↑                      next / previous hunk (falls through to
 *                                 move-line when there is nothing to review)
 * (⌘Y / ⌘N are taken by the browser: ⌘N opens a window and can't be caught,
 * Ctrl+Y is redo on Windows and Linux.)
 *
 * Undo edits the document (one undoable change, saved by autosave); Keep
 * only moves the base. The owner persists both through `ReviewHandlers`.
 */
import {
  EditorSelection,
  Prec,
  StateEffect,
  StateField,
  type EditorState,
  type Extension,
  type Range,
  type Text,
} from "@codemirror/state";
import {
  Decoration,
  EditorView,
  keymap,
  ViewPlugin,
  WidgetType,
  type DecorationSet,
} from "@codemirror/view";

import {
  diffLines,
  spliceLines,
  splitLines,
  toHunks,
  type DiffHunk,
} from "@/lib/diff";

import { h, isApplePlatform } from "../dom";

export interface ReviewSummary {
  /** Hunks still to review. */
  count: number;
  /** 0-based index of the hunk at or after the cursor (-1 when none). */
  active: number;
}

export interface ReviewHandlers {
  /** A hunk was kept; persist the new base. */
  keep: (hunk: DiffHunk) => void;
  /** `count` hunks were undone in the document; persist after the save. */
  undone: (count: number) => void;
  /** Hunk count or the current hunk changed. */
  summary: (summary: ReviewSummary) => void;
}

/** Sets (or with null clears) the reviewed content to diff against. */
export const setReviewBase = StateEffect.define<string | null>();

interface ReviewState {
  base: string | null;
  hunks: DiffHunk[];
}

const EMPTY: ReviewState = { base: null, hunks: [] };

/** Above this many characters a file is not diffed on every keystroke. */
const MAX_REVIEW_CHARS = 400_000;

const computeHunks = (base: string, doc: Text) =>
  base.length + doc.length > MAX_REVIEW_CHARS
    ? []
    : toHunks(diffLines(splitLines(base), splitLines(doc.toString())));

const reviewField = StateField.define<ReviewState>({
  create: () => EMPTY,
  update(value, tr) {
    let base = value.base;
    for (const effect of tr.effects) {
      if (effect.is(setReviewBase)) base = effect.value;
    }
    if (base === null) return base === value.base ? value : EMPTY;
    if (base === value.base && !tr.docChanged) return value;
    return { base, hunks: computeHunks(base, tr.state.doc) };
  },
});

/* ───────────────────────────── geometry ───────────────────────────── */

/** Document range of a hunk's added lines (empty at the deletion point). */
const hunkRange = (doc: Text, hunk: DiffHunk) => {
  if (hunk.newLines.length > 0) {
    return {
      from: doc.line(hunk.newStart + 1).from,
      to: doc.line(hunk.newStart + hunk.newLines.length).to,
    };
  }
  const at =
    hunk.newStart < doc.lines && doc.length > 0
      ? doc.line(hunk.newStart + 1).from
      : doc.length;
  return { from: at, to: at };
};

/** The hunk the cursor is in, else the next one after it, else the last. */
const activeIndex = (state: EditorState, hunks: DiffHunk[]) => {
  if (hunks.length === 0) return -1;
  const line = state.doc.lineAt(state.selection.main.head).number - 1;
  const index = hunks.findIndex(
    (hunk) => line < hunk.newStart + Math.max(1, hunk.newLines.length),
  );
  return index === -1 ? hunks.length - 1 : index;
};

/* ───────────────────────────── actions ───────────────────────────── */

const handlersField = StateField.define<{ current: ReviewHandlers | null }>({
  create: () => ({ current: null }),
  update: (value) => value,
});

const handlersOf = (state: EditorState) =>
  state.field(handlersField, false)?.current ?? null;

/** The change that puts a hunk's base lines back in the document. */
const undoChange = (doc: Text, hunk: DiffHunk) => {
  const old = hunk.oldLines.join("\n");
  if (hunk.newLines.length > 0) {
    let { from, to } = hunkRange(doc, hunk);
    if (hunk.oldLines.length > 0) return { from, to, insert: old };
    // Only added lines: remove them with one of their line breaks.
    if (to < doc.length) to += 1;
    else if (from > 0) from -= 1;
    return { from, to, insert: "" };
  }
  if (doc.length === 0) return { from: 0, insert: old };
  if (hunk.newStart < doc.lines) {
    return { from: doc.line(hunk.newStart + 1).from, insert: `${old}\n` };
  }
  return { from: doc.length, insert: `\n${old}` };
};

const hunkAt = (state: EditorState, index?: number) => {
  const { hunks } = state.field(reviewField);
  return hunks[index ?? activeIndex(state, hunks)] ?? null;
};

/** Undoes one hunk (the current one by default). */
export const undoHunk = (view: EditorView, index?: number) => {
  const hunk = hunkAt(view.state, index);
  if (!hunk) return false;
  view.dispatch({
    changes: undoChange(view.state.doc, hunk),
    userEvent: "review.undo",
    scrollIntoView: true,
  });
  handlersOf(view.state)?.undone(1);
  return true;
};

/** Keeps one hunk (the current one by default). */
export const keepHunk = (view: EditorView, index?: number) => {
  const hunk = hunkAt(view.state, index);
  const { base } = view.state.field(reviewField);
  if (!hunk || base === null) return false;
  const next = spliceLines(
    splitLines(base),
    hunk.oldStart,
    hunk.oldLines,
    hunk.newLines,
  );
  if (!next) return false;
  view.dispatch({ effects: setReviewBase.of(next.join("\n")) });
  handlersOf(view.state)?.keep(hunk);
  return true;
};

/** Undoes every hunk in the file at once (one undoable change). */
export const undoAllHunks = (view: EditorView) => {
  const { base, hunks } = view.state.field(reviewField);
  if (base === null || hunks.length === 0) return false;
  view.dispatch({
    changes: { from: 0, to: view.state.doc.length, insert: base },
    userEvent: "review.undo",
  });
  handlersOf(view.state)?.undone(hunks.length);
  return true;
};

/** Moves the cursor to the next (1) or previous (-1) hunk, wrapping. */
export const gotoHunk = (view: EditorView, direction: 1 | -1) => {
  const { hunks } = view.state.field(reviewField);
  if (hunks.length === 0) return false;
  const line = view.state.doc.lineAt(view.state.selection.main.head).number - 1;
  const target =
    direction === 1
      ? (hunks.find((hunk) => hunk.newStart > line) ?? hunks[0])
      : (hunks.findLast(
          (hunk) => hunk.newStart + Math.max(1, hunk.newLines.length) <= line,
        ) ?? hunks[hunks.length - 1]);
  const { from } = hunkRange(view.state.doc, target);
  view.dispatch({
    selection: EditorSelection.cursor(from),
    effects: EditorView.scrollIntoView(from, { y: "center" }),
  });
  view.focus();
  return true;
};

/** Number of hunks still to review in this view. */
export const reviewHunkCount = (state: EditorState) =>
  state.field(reviewField, false)?.hunks.length ?? 0;

/* ───────────────────────────── widgets ───────────────────────────── */

class RemovedLines extends WidgetType {
  constructor(readonly lines: string[]) {
    super();
  }
  eq(other: RemovedLines) {
    return other.lines.join("\n") === this.lines.join("\n");
  }
  toDOM() {
    return h(
      "div",
      { className: "cm-review-removed", ariaLabel: "Removed lines" },
      ...this.lines.map((line) =>
        h("div", { className: "cm-review-removed-line" }, line || "\u200b"),
      ),
    );
  }
  ignoreEvent() {
    return false;
  }
}

const keyCaps = (parts: string[]) =>
  h(
    "span",
    { className: "cm-review-keys", ariaHidden: "true" },
    parts.join(""),
  );

class HunkBar extends WidgetType {
  constructor(
    readonly index: number,
    readonly active: boolean,
  ) {
    super();
  }
  eq(other: HunkBar) {
    return other.index === this.index && other.active === this.active;
  }
  toDOM(view: EditorView) {
    const apple = isApplePlatform();
    const button = (
      label: string,
      keys: string[],
      className: string,
      run: () => void,
    ) =>
      h(
        "button",
        {
          type: "button",
          className: `cm-review-button ${className}`,
          title: `${label} this change (${keys.join(apple ? "" : "+")})`,
          onmousedown: (event: MouseEvent) => event.preventDefault(),
          onclick: run,
        },
        label,
        keyCaps(keys),
      );
    return h(
      "div",
      { className: "cm-review-anchor" },
      h(
        "div",
        {
          className: `cm-review-bar${this.active ? " cm-review-bar-active" : ""}`,
          role: "group",
          ariaLabel: `Change ${this.index + 1}`,
        },
        button(
          "Undo",
          apple ? ["⌘", "⇧", "⌫"] : ["Ctrl", "Shift", "⌫"],
          "cm-review-undo",
          () => void undoHunk(view, this.index),
        ),
        button(
          "Keep",
          apple ? ["⌘", "⇧", "↵"] : ["Ctrl", "Shift", "↵"],
          "cm-review-keep",
          () => void keepHunk(view, this.index),
        ),
      ),
    );
  }
  ignoreEvent() {
    return true;
  }
}

const buildDecorations = (state: EditorState): DecorationSet => {
  const { hunks } = state.field(reviewField);
  if (hunks.length === 0) return Decoration.none;
  const { doc } = state;
  const active = activeIndex(state, hunks);
  const ranges: Range<Decoration>[] = [];

  for (const hunk of hunks) {
    const { from, to } = hunkRange(doc, hunk);
    const atEnd = hunk.newLines.length === 0 && from === doc.length;
    if (hunk.oldLines.length > 0) {
      ranges.push(
        Decoration.widget({
          widget: new RemovedLines(hunk.oldLines),
          block: true,
          side: atEnd ? 1 : -2,
        }).range(from),
      );
    }
    for (let i = 0; i < hunk.newLines.length; i++) {
      ranges.push(
        Decoration.line({ class: "cm-review-added" }).range(
          doc.line(hunk.newStart + 1 + i).from,
        ),
      );
    }
    // The bar sits before the line after the hunk rather than after the
    // hunk's last line: a block widget right after the line being typed in
    // makes CodeMirror drop that line's break when it reads the edit.
    const lastLine = hunk.newStart + hunk.newLines.length;
    const barAt =
      hunk.newLines.length === 0
        ? { pos: from, side: atEnd ? 2 : -1 }
        : lastLine < doc.lines
          ? { pos: doc.line(lastLine + 1).from, side: -1 }
          : { pos: to, side: 1 };
    ranges.push(
      Decoration.widget({
        widget: new HunkBar(hunk.index, hunk.index === active),
        block: true,
        side: barAt.side,
      }).range(barAt.pos),
    );
  }
  return Decoration.set(ranges, true);
};

/** Block widgets must come from a state field, not a view plugin. */
const decorationsField = StateField.define<DecorationSet>({
  create: buildDecorations,
  update(value, tr) {
    const before = tr.startState.field(reviewField);
    const after = tr.state.field(reviewField);
    if (
      before === after &&
      !(
        tr.selection &&
        after.hunks.length > 0 &&
        activeIndex(tr.startState, before.hunks) !==
          activeIndex(tr.state, after.hunks)
      )
    ) {
      return value.map(tr.changes);
    }
    return buildDecorations(tr.state);
  },
  provide: (field) => EditorView.decorations.from(field),
});

/** Tells the owner when the hunk count or current hunk changes. */
const summaryPlugin = ViewPlugin.define((view) => {
  let last = "";
  const report = () => {
    const { base, hunks } = view.state.field(reviewField);
    if (base === null) {
      last = "";
      return;
    }
    const summary = {
      count: hunks.length,
      active: activeIndex(view.state, hunks),
    };
    const key = `${summary.count}:${summary.active}`;
    if (key === last) return;
    last = key;
    // Not during an update: the owner sets React state.
    queueMicrotask(() => handlersOf(view.state)?.summary(summary));
  };
  report();
  return { update: report };
});

/**
 * The minimap sits over the right edge of the scroller, so the hunk bar
 * measures it and stays to its left.
 */
const minimapInset = ViewPlugin.define((view) => {
  let last = -1;
  const measure = () =>
    view.requestMeasure({
      read: () =>
        view.scrollDOM.querySelector<HTMLElement>(".cm-minimap-gutter")
          ?.offsetWidth ?? 0,
      write: (width) => {
        if (width === last) return;
        last = width;
        view.dom.style.setProperty("--cm-review-inset", `${width}px`);
      },
    });
  measure();
  return {
    update(update) {
      if (update.geometryChanged) measure();
    },
  };
});

const reviewKeymap = Prec.highest(
  keymap.of([
    { key: "Mod-Shift-Enter", run: (view) => keepHunk(view) },
    { key: "Mod-Shift-Backspace", run: (view) => undoHunk(view) },
    { key: "Alt-ArrowDown", run: (view) => gotoHunk(view, 1) },
    { key: "Alt-ArrowUp", run: (view) => gotoHunk(view, -1) },
  ]),
);

const reviewTheme = EditorView.baseTheme({
  ".cm-review-added, .cm-review-added.cm-activeLine": {
    backgroundColor: "color-mix(in oklch, var(--diff-add) 14%, transparent)",
  },
  ".cm-review-removed": {
    backgroundColor: "color-mix(in oklch, var(--diff-del) 12%, transparent)",
    color: "var(--muted-foreground)",
    fontFamily: "var(--font-mono)",
    userSelect: "none",
  },
  ".cm-review-removed-line": {
    padding: "0 2px 0 6px",
    whiteSpace: "pre",
    textDecoration: "line-through",
    textDecorationColor:
      "color-mix(in oklch, var(--diff-del) 55%, transparent)",
  },
  // A row of its own under the hunk, so the bar never covers code.
  ".cm-review-anchor": {
    display: "flex",
    justifyContent: "flex-end",
    padding: "1px 12px 3px 0",
  },
  ".cm-review-bar": {
    position: "sticky",
    right: "calc(var(--cm-review-inset, 0px) + 12px)",
    display: "flex",
    gap: "2px",
    padding: "2px",
    borderRadius: "var(--radius-sm)",
    border: "1px solid var(--border)",
    backgroundColor: "var(--popover)",
    boxShadow: "0 6px 16px -8px oklch(0 0 0 / 0.5)",
    opacity: "0.72",
    transition: "opacity var(--duration-fast, 120ms)",
  },
  ".cm-review-bar-active, .cm-review-bar:hover, .cm-review-bar:focus-within": {
    opacity: "1",
  },
  ".cm-review-button": {
    display: "inline-flex",
    alignItems: "center",
    gap: "6px",
    height: "20px",
    padding: "0 6px",
    borderRadius: "calc(var(--radius-sm) - 2px)",
    color: "var(--foreground)",
    fontFamily: "var(--font-sans)",
    fontSize: "11.5px",
    fontWeight: "500",
    cursor: "pointer",
    outline: "none",
  },
  ".cm-review-button:hover": { backgroundColor: "var(--muted)" },
  ".cm-review-keep": {
    backgroundColor: "var(--primary)",
    color: "var(--primary-foreground)",
  },
  ".cm-review-keep:hover": {
    backgroundColor:
      "color-mix(in oklch, var(--primary) 88%, var(--background))",
  },
  ".cm-review-button:focus-visible": {
    outline: "2px solid var(--ring)",
    outlineOffset: "1px",
  },
  ".cm-review-keys": {
    fontFamily: "var(--font-mono)",
    fontSize: "10.5px",
    opacity: "0.7",
    letterSpacing: "0.04em",
  },
  "@media (pointer: coarse)": {
    ".cm-review-button": { height: "36px", padding: "0 12px" },
    ".cm-review-keys": { display: "none" },
  },
});

/**
 * The review extension. `handlers` is read on every action, so the owner can
 * swap its callbacks without reconfiguring the editor.
 */
export const review = (handlers: { current: ReviewHandlers | null }) =>
  [
    handlersField.init(() => handlers),
    reviewField,
    decorationsField,
    summaryPlugin,
    minimapInset,
    reviewKeymap,
    reviewTheme,
  ] satisfies Extension;
