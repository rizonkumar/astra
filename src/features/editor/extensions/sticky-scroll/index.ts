import { syntaxTree } from "@codemirror/language";
import { EditorSelection, type Extension } from "@codemirror/state";
import { EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { highlightTree } from "@lezer/highlight";

import { h } from "../dom";
import { highlightStyle } from "../highlight-style";
import { enclosingScopes, stickyScopes, type Scope } from "./scopes";

const MAX_ROWS = 5;
/** The most of the pane's height the rows may take. */
const MAX_SHARE = 1 / 3;
/** Narrower panes keep their few lines for code. */
const MIN_WIDTH = 480;
/** Enough of a long line to fill any pane. */
const MAX_CHARS = 600;

/** What scrolls the page without moving the cursor. */
const BY_HAND = ["wheel", "touchmove", "pointerdown"] as const;

interface Layout {
  scopes: Scope[];
  /** How far the last row is pushed up by the end of its block. */
  push: number;
  lineHeight: number;
  width: number;
  gutter: number;
  /** From the gutter's left edge to the numbers' right one; 0 without them. */
  numbers: number;
  scrollLeft: number;
}

const HIDDEN: Layout = {
  scopes: [],
  push: 0,
  lineHeight: 0,
  width: 0,
  gutter: 0,
  numbers: 0,
  scrollLeft: 0,
};

/** The text of a line in the editor's colours. */
const renderCode = (view: EditorView, line: { from: number; to: number }) => {
  const { state } = view;
  const to = Math.min(line.to, line.from + MAX_CHARS);
  const code = h("span", { className: "cm-sticky-text" });
  let at = line.from;
  const plain = (until: number) => {
    if (until > at) code.append(state.sliceDoc(at, until));
  };
  highlightTree(
    syntaxTree(state),
    highlightStyle,
    (from, end, className) => {
      const start = Math.max(from, at);
      const stop = Math.min(end, to);
      if (stop <= start) return;
      plain(start);
      code.append(h("span", { className }, state.sliceDoc(start, stop)));
      at = stop;
    },
    line.from,
    to,
  );
  plain(to);
  return code;
};

/**
 * The opening lines of the blocks around the code in view, kept at the top.
 * A copy for the eye and the pointer: the lines themselves are in the text,
 * so screen readers are not told twice.
 */
class StickyScroll {
  readonly dom = h("div", { className: "cm-sticky-scroll" });
  private readonly box = h("div", { className: "cm-sticky-box" });
  private readonly observer: ResizeObserver;
  private layout = HIDDEN;
  private maxRows = 0;
  private rendered = "";
  /** Blocks around a line, for the text and tree they were read from. */
  private cache = new Map<number, Scope[]>();
  /** The cursor was moved last, not the page: it must stay in sight. */
  private followsCursor = true;

  constructor(private readonly view: EditorView) {
    this.dom.setAttribute("aria-hidden", "true");
    this.dom.append(this.box);
    view.scrollDOM.prepend(this.dom);
    const passive = { passive: true };
    view.scrollDOM.addEventListener("scroll", this.measure, passive);
    for (const event of BY_HAND) {
      view.scrollDOM.addEventListener(event, this.movedByHand, passive);
    }
    this.box.addEventListener("mousedown", this.onMouseDown);
    this.box.addEventListener("click", this.onClick);
    this.observer = new ResizeObserver(this.measure);
    this.observer.observe(view.scrollDOM);
    this.measure();
  }

  update(update: ViewUpdate) {
    const reparsed =
      syntaxTree(update.startState) !== syntaxTree(update.state) ||
      update.startState.tabSize !== update.state.tabSize;
    if (update.docChanged || reparsed) {
      this.cache.clear();
      this.rendered = "";
    }
    if (update.docChanged || update.selectionSet) this.followsCursor = true;
    if (
      update.docChanged ||
      reparsed ||
      update.selectionSet ||
      update.focusChanged ||
      update.geometryChanged
    ) {
      this.measure();
    }
  }

  destroy() {
    this.observer.disconnect();
    const { scrollDOM } = this.view;
    scrollDOM.removeEventListener("scroll", this.measure);
    for (const event of BY_HAND) {
      scrollDOM.removeEventListener(event, this.movedByHand);
    }
    this.dom.remove();
  }

  /** Room for the rows above the cursor's line, when it is scrolled to. */
  margin() {
    if (this.maxRows === 0) return 0;
    const { state } = this.view;
    const line = state.doc.lineAt(state.selection.main.head).number;
    const rows = Math.min(this.maxRows, this.scopesOf(line).length);
    return rows * this.view.defaultLineHeight;
  }

  /** The page was moved by hand: rows may cover the cursor until it moves. */
  private readonly movedByHand = () => {
    this.followsCursor = false;
  };

  keyPressed() {
    this.followsCursor = true;
  }

  private readonly measure = () =>
    this.view.requestMeasure({
      key: this,
      read: () => this.read(),
      write: (layout: Layout) => this.write(layout),
    });

  private scopesOf(line: number) {
    let scopes = this.cache.get(line);
    if (!scopes) {
      scopes = enclosingScopes(this.view.state, line);
      this.cache.set(line, scopes);
    }
    return scopes;
  }

  private read(): Layout {
    const { view } = this;
    const { scrollDOM, defaultLineHeight: lineHeight } = view;
    const { clientWidth, clientHeight, scrollTop, scrollLeft } = scrollDOM;
    this.maxRows =
      clientWidth < MIN_WIDTH
        ? 0
        : Math.min(
            MAX_ROWS,
            Math.floor((clientHeight * MAX_SHARE) / lineHeight),
          );
    const top = scrollTop - view.documentPadding.top;
    if (this.maxRows === 0 || top <= 0) return HIDDEN;

    const { doc, selection } = view.state;
    let rows = this.maxRows;
    if (this.followsCursor) {
      const cursor = view.lineBlockAt(selection.main.head).top - top;
      if (cursor > -lineHeight && cursor < rows * lineHeight) {
        rows = Math.max(0, Math.floor((cursor + 1) / lineHeight));
      }
    }
    const scopes = stickyScopes(
      rows,
      (row) =>
        doc.lineAt(view.lineBlockAtHeight(top + row * lineHeight).from).number,
      (line) => this.scopesOf(line),
    );
    if (scopes.length === 0) return HIDDEN;

    const last = scopes[scopes.length - 1];
    const { bottom } = view.lineBlockAt(
      doc.line(Math.min(last.end, doc.lines)).from,
    );
    const gutters = scrollDOM.querySelector<HTMLElement>(
      ":scope > .cm-gutters",
    );
    const numbers = gutters?.querySelector<HTMLElement>(".cm-lineNumbers");
    return {
      scopes,
      push: Math.min(0, bottom - top - scopes.length * lineHeight),
      lineHeight,
      width: clientWidth,
      gutter: gutters?.offsetWidth ?? 0,
      numbers: numbers ? numbers.offsetLeft + numbers.offsetWidth : 0,
      scrollLeft,
    };
  }

  private write(layout: Layout) {
    this.layout = layout;
    const { scopes, push, lineHeight, width, gutter, numbers, scrollLeft } =
      layout;
    this.dom.classList.toggle("cm-sticky-shown", scopes.length > 0);
    if (scopes.length === 0) return;

    const key = `${scopes.map(({ line }) => line).join()}|${numbers > 0}`;
    if (key !== this.rendered) {
      this.rendered = key;
      this.box.replaceChildren(...scopes.map((scope) => this.renderRow(scope)));
    }
    const { style } = this.box;
    style.width = `calc(${width}px - var(--cm-minimap-width, 0px))`;
    style.height = `${scopes.length * lineHeight + push}px`;
    style.setProperty("--sticky-line", `${lineHeight}px`);
    style.setProperty("--sticky-gutter", `${gutter}px`);
    style.setProperty("--sticky-numbers", `${numbers}px`);
    style.setProperty("--sticky-scroll", `${-scrollLeft}px`);
    style.setProperty("--sticky-push", `${push}px`);
    style.tabSize = String(this.view.state.tabSize);
  }

  private renderRow({ line }: Scope) {
    const row = h(
      "div",
      { className: "cm-sticky-row" },
      h(
        "span",
        { className: "cm-sticky-number" },
        this.layout.numbers > 0 ? String(line) : "",
      ),
      h(
        "span",
        { className: "cm-sticky-code" },
        renderCode(this.view, this.view.state.doc.line(line)),
      ),
    );
    row.dataset.line = String(line);
    return row;
  }

  /** The editor keeps its focus, and the press doesn't start a selection. */
  private readonly onMouseDown = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
  };

  private readonly onClick = (event: MouseEvent) => {
    const row = (event.target as Element).closest<HTMLElement>("[data-line]");
    const { view } = this;
    if (!row) return;
    const { doc } = view.state;
    const line = doc.line(Math.min(Number(row.dataset.line), doc.lines));
    const position =
      line.from + (line.text.length - line.text.trimStart().length);
    view.dispatch({
      selection: EditorSelection.cursor(position),
      effects: EditorView.scrollIntoView(position, { y: "start", yMargin: 0 }),
      userEvent: "select.pointer",
    });
    view.focus();
  };
}

const plugin = ViewPlugin.fromClass(StickyScroll, {
  eventObservers: {
    keydown() {
      this.keyPressed();
    },
  },
  provide: (self) =>
    EditorView.scrollMargins.of((view) => {
      const top = view.plugin(self)?.margin();
      return top ? { top } : null;
    }),
});

const theme = EditorView.baseTheme({
  // Takes no room of its own; sticks like the gutters and the minimap do.
  ".cm-sticky-scroll": {
    display: "none",
    position: "sticky",
    top: "0",
    left: "0",
    width: "0",
    height: "0",
    flexShrink: "0",
    // Over the gutters (200) and the minimap's edge (201).
    zIndex: "202",
  },
  ".cm-sticky-scroll.cm-sticky-shown": { display: "block" },
  ".cm-sticky-box": {
    boxSizing: "content-box",
    position: "absolute",
    top: "0",
    left: "0",
    overflow: "hidden",
    borderBottom: "1px solid var(--border)",
    backgroundColor: "var(--background)",
    userSelect: "none",
  },
  ".cm-sticky-row": {
    position: "relative",
    display: "flex",
    height: "var(--sticky-line)",
    lineHeight: "var(--sticky-line)",
    whiteSpace: "pre",
    cursor: "pointer",
    backgroundColor: "var(--background)",
  },
  // The end of the innermost block pushes its line out under the others.
  ".cm-sticky-row:last-child": { transform: "translateY(var(--sticky-push))" },
  ".cm-sticky-row:not(:last-child)": { zIndex: "1" },
  ".cm-sticky-row:hover": {
    backgroundColor: "color-mix(in oklab, var(--muted) 60%, var(--background))",
  },
  ".cm-sticky-number": {
    flexShrink: "0",
    boxSizing: "border-box",
    width: "var(--sticky-gutter)",
    paddingRight: "calc(var(--sticky-gutter) - var(--sticky-numbers) + 8px)",
    textAlign: "right",
    fontVariantNumeric: "tabular-nums",
    color: "var(--muted-foreground)",
  },
  ".cm-sticky-code": { flex: "1", minWidth: "0", overflow: "hidden" },
  ".cm-sticky-text": {
    display: "inline-block",
    // The padding of the editor's own lines.
    paddingLeft: "6px",
    transform: "translateX(var(--sticky-scroll))",
  },
});

/** Keeps the lines that open the blocks you are in at the top while you scroll. */
export const stickyScroll: Extension = [plugin, theme];
