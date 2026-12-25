import {
  StateEffect,
  StateField,
  Transaction,
  type EditorState,
  type Range,
  type Text,
} from "@codemirror/state";
import { Decoration, EditorView, WidgetType } from "@codemirror/view";

/** 1-based line, 0-based column. */
export interface CursorPosition {
  line: number;
  column: number;
}

export interface RemoteCursor {
  userId: string;
  name: string;
  anchor: CursorPosition;
  head: CursorPosition;
}

/** Someone's cursor in this editor's text, as offsets. */
interface PlacedCursor {
  /** Where they said it is: their own moves change it, our edits don't. */
  sent: string;
  cursor: RemoteCursor;
  anchor: number;
  head: number;
}

/** Their text can be ahead of ours for a moment, so it is held inside ours. */
export const toOffset = (doc: Text, { line, column }: CursorPosition) => {
  const { from, to } = doc.line(Math.min(Math.max(line, 1), doc.lines));
  return Math.min(from + column, to);
};

export const toPosition = (doc: Text, offset: number): CursorPosition => {
  const line = doc.lineAt(offset);
  return { line: line.number, column: offset - line.from };
};

export const setRemoteCursors = StateEffect.define<RemoteCursor[]>();

const place = (doc: Text, cursor: RemoteCursor): PlacedCursor => ({
  cursor,
  sent: JSON.stringify(cursor),
  anchor: toOffset(doc, cursor.anchor),
  head: toOffset(doc, cursor.head),
});

class CaretWidget extends WidgetType {
  constructor(
    readonly name: string,
    /** A new move draws it again, which shows the name again. */
    readonly sent: string,
    /** On the first line the name would be cut off above. */
    readonly below: boolean,
  ) {
    super();
  }
  eq(other: CaretWidget) {
    return other.sent === this.sent && other.below === this.below;
  }
  toDOM() {
    const caret = document.createElement("span");
    caret.className = "cm-remote-caret";
    caret.setAttribute("aria-hidden", "true");
    const label = document.createElement("span");
    label.className = `cm-remote-name${this.below ? " cm-remote-name-below" : ""}`;
    label.textContent = this.name;
    caret.append(label);
    return caret;
  }
  ignoreEvent() {
    return true;
  }
}

const selectionMark = Decoration.mark({ class: "cm-remote-selection" });

const decorate = (state: EditorState, placed: PlacedCursor[]) => {
  const ranges: Range<Decoration>[] = [];
  for (const { cursor, sent, anchor, head } of placed) {
    const from = Math.min(anchor, head);
    const to = Math.max(anchor, head);
    if (from < to) ranges.push(selectionMark.range(from, to));
    ranges.push(
      Decoration.widget({
        widget: new CaretWidget(
          cursor.name,
          sent,
          state.doc.lineAt(head).number === 1,
        ),
        side: 1,
      }).range(head),
    );
  }
  return Decoration.set(ranges, true);
};

const field = StateField.define<PlacedCursor[]>({
  create: () => [],
  update(placed, tr) {
    let next = placed;
    if (tr.docChanged && placed.length > 0) {
      next = tr.annotation(Transaction.remote)
        ? // Their text arrived: the place they named is right again.
          placed.map((item) => ({
            ...place(tr.newDoc, item.cursor),
            sent: item.sent,
          }))
        : placed.map(({ cursor, sent, anchor, head }) => {
            const moved = {
              anchor: tr.changes.mapPos(anchor),
              head: tr.changes.mapPos(head),
            };
            return {
              ...moved,
              sent,
              cursor: {
                ...cursor,
                anchor: toPosition(tr.newDoc, moved.anchor),
                head: toPosition(tr.newDoc, moved.head),
              },
            };
          });
    }
    for (const effect of tr.effects) {
      if (effect.is(setRemoteCursors)) {
        next = effect.value.map((cursor) => place(tr.newDoc, cursor));
      }
    }
    return next;
  },
  provide: (self) =>
    EditorView.decorations.compute([self, "doc"], (state) =>
      decorate(state, state.field(self)),
    ),
});

/** Where other people's cursors are in this editor's text. */
export const remotePlaces = (state: EditorState) =>
  (state.field(field, false) ?? []).flatMap(({ anchor, head }) => [
    anchor,
    head,
  ]);

const theme = EditorView.baseTheme({
  ".cm-remote-caret": {
    position: "relative",
    display: "inline-block",
    width: "0",
    height: "1.2em",
    verticalAlign: "text-bottom",
    borderLeft: "2px solid var(--muted-foreground)",
    marginInline: "-1px",
    pointerEvents: "none",
  },
  ".cm-remote-name": {
    position: "absolute",
    bottom: "100%",
    left: "-2px",
    zIndex: "2",
    maxWidth: "16ch",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    padding: "0 5px",
    borderRadius: "4px 4px 4px 0",
    backgroundColor: "var(--foreground)",
    color: "var(--background)",
    fontFamily: "var(--font-sans)",
    fontSize: "10.5px",
    fontWeight: "500",
    lineHeight: "16px",
    // It covers the line above, so it leaves once they stop.
    animation: "cm-remote-name 300ms 2.5s forwards",
  },
  "@keyframes cm-remote-name": { to: { opacity: "0" } },
  ".cm-remote-name-below": {
    bottom: "auto",
    top: "100%",
    borderRadius: "0 4px 4px 4px",
  },
  ".cm-remote-selection": {
    backgroundColor:
      "color-mix(in oklab, var(--muted-foreground) 28%, transparent)",
  },
});

const listeners = new WeakMap<EditorView, (view: EditorView) => void>();

/** Hears when the person at `view` moves its cursor or types. */
export const onOwnCursor = (
  view: EditorView,
  listener: (view: EditorView) => void,
) => {
  listeners.set(view, listener);
  return () => void listeners.delete(view);
};

const ownCursor = EditorView.updateListener.of((update) => {
  // Someone else's edit moving this cursor isn't news to them.
  const typed = update.transactions.some(
    (tr) => tr.docChanged && !tr.annotation(Transaction.remote),
  );
  if (update.view.hasFocus && (update.selectionSet || typed)) {
    listeners.get(update.view)?.(update.view);
  }
});

/** Where the others are in this file; fed by `useLiveCursors`. */
export const remoteCursors = [field, theme, ownCursor];
