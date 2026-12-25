/**
 * Inline review of an agent's edits, like Cursor. The run's hunks (the file
 * before the run → as the run left it) are placed in the editor's text as it
 * is now, so edits made after the run never show as the agent's. Added lines
 * are tinted with the diff tokens, removed lines show as a block above them,
 * and each open hunk carries a small Undo / Keep bar.
 *
 * Keys while a file has changes to review:
 *   ⌘⇧↵ / Ctrl+Shift+Enter       keep the current hunk
 *   ⌘⇧⌫ / Ctrl+Shift+Backspace   undo the current hunk
 *   ⌥↓ / ⌥↑                      next / previous hunk (falls through to
 *                                 move-line when there is nothing to review)
 * (⌘Y / ⌘N are taken by the browser: ⌘N opens a window and can't be caught,
 * Ctrl+Y is redo on Windows and Linux.)
 *
 * Undo edits the document (one undoable change, saved by autosave), so ⌘Z
 * brings the hunk back and the counts follow the text. Keep only marks the
 * hunk. The owner persists both through `ReviewHandlers`.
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
  countHunks,
  EDITED_MESSAGE,
  isOpen,
  locateHunks,
  runHunks,
  type AgentHunk,
} from "@/lib/review";

import { blockUnder } from "../block-widget";
import { h, isApplePlatform, keyLabel } from "../dom";

export interface ReviewSummary {
  /** Hunks still to review. */
  count: number;
  /** Of those, hunks that read exactly as the agent left them. */
  untouched: number;
  /** 0-based index of the hunk at or after the cursor (-1 when none). */
  active: number;
  kept: number;
  undone: number;
}

export interface ReviewHandlers {
  /** A hunk was kept; persist it. */
  keep: (hunkId: number) => void;
  /** Hunks were undone in the document; persist after the save. */
  undone: () => void;
  /** ⌘Z changed the document: it may have brought undone hunks back. */
  restored: () => void;
  /** An action could not run; tell the user why. */
  blocked: (message: string) => void;
  /** Hunk counts or the current hunk changed. */
  summary: (summary: ReviewSummary) => void;
}

/** What to review: the file before the run, as the run left it, and kept hunk ids. */
export interface ReviewSource {
  before: string;
  final: string;
  keptIds: readonly number[];
}

/** Sets (or with null clears) the run under review. */
export const setReview = StateEffect.define<ReviewSource | null>();

/**
 * Marks the review closed on the server (every hunk kept or undone). Only a
 * hunk that reads exactly as the agent left it shows again, e.g. after ⌘Z.
 */
export const setReviewClosed = StateEffect.define<boolean>();

/** Asks the review to re-locate its hunks now (after lazy edits). */
export const refreshReview = StateEffect.define<null>();

interface ReviewState {
  source: ReviewSource | null;
  /** The run's hunks, computed once per source. */
  run: ReturnType<typeof runHunks>;
  /** Every run hunk placed in the text now. */
  all: AgentHunk[];
  /** The ones still to review, in document order. */
  hunks: AgentHunk[];
  closed: boolean;
  /**
   * Large files only: the text changed since the hunks were placed and the
   * re-location is waiting for a pause in typing. Actions refresh first.
   */
  stale: boolean;
}

const EMPTY: ReviewState = {
  source: null,
  run: [],
  all: [],
  hunks: [],
  closed: false,
  stale: false,
};

/** Above this many characters a file is not diffed on every keystroke. */
const MAX_REVIEW_CHARS = 400_000;

/**
 * From this many characters, typing does not re-locate the hunks on every
 * keystroke; the field goes stale and a pause in typing refreshes it.
 */
const LAZY_REVIEW_CHARS = 50_000;
const REFRESH_DELAY_MS = 200;

const place = (
  source: ReviewSource,
  run: ReviewState["run"],
  doc: Text,
  closed: boolean,
): ReviewState => {
  if (
    source.before.length + source.final.length + doc.length >
    MAX_REVIEW_CHARS
  ) {
    return { source, run: [], all: [], hunks: [], closed, stale: false };
  }
  const all = locateHunks(run, source.final, doc.toString(), source.keptIds);
  const hunks = all.filter((hunk) =>
    closed ? hunk.state === "pending" : isOpen(hunk),
  );
  return { source, run, all, hunks, closed, stale: false };
};

const reviewField = StateField.define<ReviewState>({
  create: () => EMPTY,
  update(value, tr) {
    let source = value.source;
    let closed = value.closed;
    for (const effect of tr.effects) {
      if (effect.is(setReview)) source = effect.value;
      if (effect.is(setReviewClosed)) closed = effect.value;
    }
    if (source === null) return source === value.source ? value : EMPTY;
    const refresh = tr.effects.some((effect) => effect.is(refreshReview));
    const unchanged = source === value.source && closed === value.closed;
    if (unchanged && !tr.docChanged && !(refresh && value.stale)) return value;
    if (
      unchanged &&
      tr.docChanged &&
      !refresh &&
      tr.state.doc.length > LAZY_REVIEW_CHARS
    ) {
      return value.stale ? value : { ...value, stale: true };
    }
    const run =
      source.before === value.source?.before &&
      source.final === value.source?.final
        ? value.run
        : runHunks(source.before, source.final);
    return place(source, run, tr.state.doc, closed);
  },
});

/* ───────────────────────────── geometry ───────────────────────────── */

/** Document range of a hunk's lines now (empty at a deletion point). */
const hunkRange = (doc: Text, hunk: AgentHunk) => {
  if (hunk.current.length > 0) {
    return {
      from: doc.line(hunk.at + 1).from,
      to: doc.line(hunk.at + hunk.current.length).to,
    };
  }
  const at =
    hunk.at < doc.lines && doc.length > 0
      ? doc.line(hunk.at + 1).from
      : doc.length;
  return { from: at, to: at };
};

/** The hunk the cursor is in, else the next one after it, else the last. */
const activeIndex = (state: EditorState, hunks: AgentHunk[]) => {
  if (hunks.length === 0) return -1;
  const line = state.doc.lineAt(state.selection.main.head).number - 1;
  const index = hunks.findIndex(
    (hunk) => line < hunk.at + Math.max(1, hunk.current.length),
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

/** The change that puts a hunk's lines back as they were before the run. */
const undoChange = (state: EditorState, hunk: AgentHunk) => {
  // The editor's text always uses LF; the save puts the file's own back.
  const { doc } = state;
  const old = hunk.before.join("\n");
  if (hunk.current.length > 0) {
    let { from, to } = hunkRange(doc, hunk);
    if (hunk.before.length > 0) return { from, to, insert: old };
    // Only added lines: remove them with one of their line breaks.
    if (to < doc.length) to += 1;
    else if (from > 0) from -= 1;
    return { from, to, insert: "" };
  }
  if (doc.length === 0) return { from: 0, insert: old };
  if (hunk.at < doc.lines) {
    return { from: doc.line(hunk.at + 1).from, insert: `${old}\n` };
  }
  return { from: doc.length, insert: `\n${old}` };
};

/**
 * Brings stale hunks up to date. A click on a bar drawn from stale hunks
 * names the hunk by index, which may have moved, so the clicked hunk is
 * remembered by id and looked up again once refreshed; null if it is gone
 * (the redrawn bars then show what is left).
 */
const resolveHunk = (view: EditorView, index?: number) => {
  const before = view.state.field(reviewField);
  if (!before.stale) return hunkAt(view.state, index);
  const clickedId = index === undefined ? undefined : before.hunks[index]?.id;
  view.dispatch({ effects: refreshReview.of(null) });
  if (clickedId === undefined) return hunkAt(view.state, index);
  const { hunks } = view.state.field(reviewField);
  return hunks.find((hunk) => hunk.id === clickedId) ?? null;
};

const hunkAt = (state: EditorState, index?: number) => {
  const { hunks } = state.field(reviewField);
  return hunks[index ?? activeIndex(state, hunks)] ?? null;
};

/** Undoes one hunk (the current one by default). */
export const undoHunk = (view: EditorView, index?: number) => {
  const hunk = resolveHunk(view, index);
  if (!hunk) return false;
  if (hunk.state === "edited") {
    handlersOf(view.state)?.blocked(EDITED_MESSAGE);
    return true;
  }
  view.dispatch({
    changes: undoChange(view.state, hunk),
    userEvent: "review.undo",
    scrollIntoView: true,
  });
  handlersOf(view.state)?.undone();
  return true;
};

/** Keeps one hunk (the current one by default). */
export const keepHunk = (view: EditorView, index?: number) => {
  const hunk = resolveHunk(view, index);
  const { source } = view.state.field(reviewField);
  if (!hunk || !source) return false;
  if (source.keptIds.includes(hunk.id)) return false;
  view.dispatch({
    effects: setReview.of({
      ...source,
      keptIds: [...source.keptIds, hunk.id],
    }),
  });
  handlersOf(view.state)?.keep(hunk.id);
  return true;
};

/**
 * Undoes every open hunk at once (one undoable change). Hunks the user
 * edited since the run stay; returns how many were undone.
 */
export const undoAllHunks = (view: EditorView) => {
  resolveHunk(view);
  const { hunks } = view.state.field(reviewField);
  const pending = hunks.filter((hunk) => hunk.state === "pending");
  if (pending.length > 0) {
    view.dispatch({
      changes: pending.map((hunk) => undoChange(view.state, hunk)),
      userEvent: "review.undo",
    });
    handlersOf(view.state)?.undone();
  }
  return { undone: pending.length, edited: hunks.length - pending.length };
};

/** Moves the cursor to the next (1) or previous (-1) hunk, wrapping. */
export const gotoHunk = (view: EditorView, direction: 1 | -1) => {
  resolveHunk(view);
  const { hunks } = view.state.field(reviewField);
  if (hunks.length === 0) return false;
  const line = view.state.doc.lineAt(view.state.selection.main.head).number - 1;
  const target =
    direction === 1
      ? (hunks.find((hunk) => hunk.at > line) ?? hunks[0])
      : (hunks.findLast(
          (hunk) => hunk.at + Math.max(1, hunk.current.length) <= line,
        ) ?? hunks[hunks.length - 1]);
  const { from } = hunkRange(view.state.doc, target);
  view.dispatch({
    selection: EditorSelection.cursor(from),
    effects: EditorView.scrollIntoView(from, { y: "center" }),
  });
  view.focus();
  return true;
};

/** Whether this view treats its review as closed on the server. */
export const isReviewClosed = (state: EditorState) =>
  state.field(reviewField, false)?.closed ?? false;

/** Number of hunks still to review in this view. */
export const reviewHunkCount = (state: EditorState) =>
  state.field(reviewField, false)?.hunks.length ?? 0;

/**
 * Hunks still to review as line spans, for the minimap: the 1-based line
 * the hunk starts at and how many lines it adds and removes.
 */
export const reviewLineMarks = (state: EditorState) =>
  (state.field(reviewField, false)?.hunks ?? []).map((hunk) => ({
    line: hunk.at + 1,
    added: hunk.current.length,
    removed: hunk.before.length,
  }));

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
    /** The user changed these lines since the run: Undo explains why not. */
    readonly edited: boolean,
  ) {
    super();
  }
  eq(other: HunkBar) {
    return (
      other.index === this.index &&
      other.active === this.active &&
      other.edited === this.edited
    );
  }
  toDOM(view: EditorView) {
    const apple = isApplePlatform();
    const button = (
      label: string,
      keys: string[],
      className: string,
      run: () => void,
      /** Looks and reads disabled, but stays focusable to explain why. */
      disabledReason?: string,
    ) =>
      h(
        "button",
        {
          type: "button",
          className: `cm-review-button ${className}`,
          title: disabledReason ?? `${label} this change (${keyLabel(keys)})`,
          ...(disabledReason && { ariaDisabled: "true" }),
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
          this.edited ? "You edited these lines; undo them by hand" : undefined,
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

  hunks.forEach((hunk, index) => {
    const { from, to } = hunkRange(doc, hunk);
    const atEnd = hunk.current.length === 0 && from === doc.length;
    if (hunk.before.length > 0) {
      ranges.push(
        Decoration.widget({
          widget: new RemovedLines(hunk.before),
          block: true,
          side: atEnd ? 1 : -2,
        }).range(from),
      );
    }
    for (let i = 0; i < hunk.current.length; i++) {
      ranges.push(
        Decoration.line({ class: "cm-review-added" }).range(
          doc.line(hunk.at + 1 + i).from,
        ),
      );
    }
    // The bar sits before the line after the hunk rather than after the
    // hunk's last line: a block widget right after the line being typed in
    // makes CodeMirror drop that line's break when it reads the edit.
    const barAt =
      hunk.current.length === 0
        ? { pos: from, side: atEnd ? 2 : -1 }
        : blockUnder(doc, { number: hunk.at + hunk.current.length, to });
    ranges.push(
      Decoration.widget({
        widget: new HunkBar(index, index === active, hunk.state === "edited"),
        block: true,
        side: barAt.side,
      }).range(barAt.pos),
    );
  });
  return Decoration.set(ranges, true);
};

/** Block widgets must come from a state field, not a view plugin. */
const decorationsField = StateField.define<DecorationSet>({
  create: buildDecorations,
  update(value, tr) {
    const before = tr.startState.field(reviewField);
    const after = tr.state.field(reviewField);
    // Stale hunks have outdated line numbers: only map what is drawn.
    if (after.stale) return value.map(tr.changes);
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
    const { source, all, hunks } = view.state.field(reviewField);
    if (source === null) {
      last = "";
      return;
    }
    const { kept, undone } = countHunks(all);
    const summary = {
      count: hunks.length,
      untouched: all.filter((hunk) => hunk.state === "pending").length,
      active: activeIndex(view.state, hunks),
      kept,
      undone,
    };
    const key = `${summary.count}:${summary.untouched}:${summary.active}:${kept}:${undone}`;
    if (key === last) return;
    last = key;
    // Not during an update: the owner sets React state.
    queueMicrotask(() => handlersOf(view.state)?.summary(summary));
  };
  report();
  return {
    update: (update) => {
      report();
      if (
        update.docChanged &&
        update.transactions.some((tr) => tr.isUserEvent("undo"))
      ) {
        queueMicrotask(() => handlersOf(view.state)?.restored());
      }
    },
  };
});

/** Refreshes stale hunks once typing pauses. */
const refreshPlugin = ViewPlugin.define((view) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return {
    update: (update) => {
      if (!update.state.field(reviewField).stale) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        timer = undefined;
        // Not during an update: this dispatches.
        if (view.state.field(reviewField, false)?.stale) {
          view.dispatch({ effects: refreshReview.of(null) });
        }
      }, REFRESH_DELAY_MS);
    },
    destroy: () => clearTimeout(timer),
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
    // The minimap sits over the right edge of the scroller and publishes
    // its width (0 when hidden), so the bar stays to its left.
    right: "calc(var(--cm-minimap-width, 0px) + 12px)",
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
    height: "24px",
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
  ".cm-review-button[aria-disabled=true]": {
    color: "var(--muted-foreground)",
    cursor: "not-allowed",
  },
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
    refreshPlugin,
    reviewKeymap,
    reviewTheme,
  ] satisfies Extension;
