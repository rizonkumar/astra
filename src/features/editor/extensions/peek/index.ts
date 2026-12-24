import {
  Compartment,
  EditorState,
  Prec,
  StateEffect,
  StateField,
  type Text,
} from "@codemirror/state";
import {
  Decoration,
  EditorView,
  keymap,
  lineNumbers,
  WidgetType,
  type DecorationSet,
} from "@codemirror/view";

import { linePreview } from "../../lib/line-preview";
import { blockUnder } from "../block-widget";
import { h, kbd, svgIcon } from "../dom";
import { getLanguage, getLoadedLanguage, loadLanguage } from "../languages";
import { themeExtensions } from "../theme";
import { byFile, type PeekContent, type PeekPlace } from "./content";
import { peekTheme } from "./theme";

export type { PeekContent, PeekPlace } from "./content";

const HEIGHT = { min: 180, max: 340, share: 0.45 } as const;
/** Enough to look through; the References list has the rest. */
const MAX_LISTED = 200;
const CLOSE_PATH = "M18 6 6 18M6 6l12 12";

const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);
const plural = (count: number, noun: string) =>
  `${count} ${noun}${count === 1 ? "" : "s"}`;

let panelCount = 0;

/** The place looked at, inside the panel's own editor. */
const setTarget = StateEffect.define<PeekPlace>();

const rangeOf = (doc: Text, { line, column, length }: PeekPlace) => {
  const at = doc.line(Math.min(Math.max(1, line), doc.lines));
  const from = Math.min(at.from + column, at.to);
  return { line: at, from, to: Math.min(from + length, at.to) };
};

const targetField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, tr) {
    for (const effect of tr.effects) {
      if (!effect.is(setTarget)) continue;
      const { line, from, to } = rangeOf(tr.state.doc, effect.value);
      const marks = [
        Decoration.line({ class: "cm-peek-line" }).range(line.from),
      ];
      if (to > from) {
        marks.push(Decoration.mark({ class: "cm-peek-name" }).range(from, to));
      }
      return Decoration.set(marks);
    }
    return value;
  },
  provide: (field) => EditorView.decorations.from(field),
});

/** The panel under the line: the code on the left, the places on the right. */
class PeekPanel {
  readonly dom: HTMLElement;
  private readonly title = h("span", { className: "cm-peek-path" });
  private readonly note = h("p", { className: "cm-peek-note" });
  private readonly openButton: HTMLButtonElement;
  private readonly list: HTMLElement | null;
  private readonly id = `cm-peek-${++panelCount}`;
  /** The listed places, top to bottom. */
  private readonly options = new Map<number, HTMLElement>();
  private readonly code: EditorView;
  private readonly language = new Compartment();
  private readonly observer: ResizeObserver;
  /** The file in the code view now. */
  private shown: string | null = null;
  private gone = false;

  constructor(
    private readonly outer: EditorView,
    private readonly content: PeekContent,
    height: number,
  ) {
    const { kind, symbol, places } = content;
    const what = kind === "definition" ? "Definition" : "References";
    const label = symbol ? `${what} of ${symbol}` : what;
    this.openButton = h(
      "button",
      {
        type: "button",
        className: "cm-peek-button",
        onclick: () => this.open(),
      },
      "Open",
      kbd("↵"),
    );
    const close = h(
      "button",
      {
        type: "button",
        className: "cm-peek-button cm-peek-close",
        ariaLabel: "Close",
        title: "Close (Esc)",
        onclick: () => closePeek(outer),
      },
      svgIcon(CLOSE_PATH, "cm-peek-icon"),
    );
    const count = h(
      "span",
      { className: "cm-peek-count" },
      plural(places.length, kind === "definition" ? "definition" : "reference"),
    );

    const code = h("div", { className: "cm-peek-code" }, this.note);
    this.list = places.length > 1 ? this.renderList(label) : null;
    this.dom = h(
      "section",
      {
        className: "cm-peek",
        ariaLabel: label,
        onkeydown: (event: KeyboardEvent) => this.keydown(event),
        // The editor's own menu acts on the text around the panel.
        oncontextmenu: (event: MouseEvent) => event.stopPropagation(),
      },
      h(
        "header",
        { className: "cm-peek-header" },
        this.title,
        ...(this.list ? [count] : []),
        this.openButton,
        close,
      ),
      h(
        "div",
        { className: "cm-peek-body" },
        code,
        ...(this.list ? [this.list] : []),
      ),
    );
    this.dom.style.height = `${height}px`;

    this.code = new EditorView({ parent: code, state: this.stateOf("", "") });
    this.code.dom.addEventListener("dblclick", (event) => this.openAt(event));
    this.observer = new ResizeObserver(() => this.fit());
    this.observer.observe(outer.scrollDOM);
    const gutters = outer.scrollDOM.querySelector(":scope > .cm-gutters");
    if (gutters) this.observer.observe(gutters);
    this.fit();
    this.select(content.selected);
  }

  focus() {
    // The first place was chosen before the list had a size.
    this.revealOption();
    (this.list ?? this.code.contentDOM).focus({ preventScroll: true });
  }

  destroy() {
    this.gone = true;
    this.observer.disconnect();
    // Scrolled out of view with the focus inside: the editor takes it.
    if (this.dom.contains(document.activeElement)) {
      setTimeout(() => {
        const lost =
          !document.activeElement || document.activeElement === document.body;
        if (lost && this.outer.dom.isConnected) this.outer.focus();
      }, 0);
    }
    this.code.destroy();
  }

  /** The text can be wider than the pane; the panel is as wide as the pane. */
  private fit() {
    const { scrollDOM } = this.outer;
    const gutters = scrollDOM.querySelector<HTMLElement>(
      ":scope > .cm-gutters",
    );
    const left = gutters?.offsetWidth ?? 0;
    this.dom.style.left = `${left}px`;
    this.dom.style.width = `calc(${scrollDOM.clientWidth - left}px - var(--cm-minimap-width, 0px))`;
  }

  private get place() {
    return this.content.places[this.content.selected];
  }

  private stateOf(text: string, path: string) {
    const fileName = nameOf(path);
    const loaded = getLoadedLanguage(getLanguage(fileName));
    return EditorState.create({
      doc: text.replace(/\r\n?/g, "\n"),
      extensions: [
        themeExtensions(),
        this.language.of(loaded ?? []),
        lineNumbers(),
        targetField,
        EditorState.readOnly.of(true),
        EditorView.editable.of(false),
        EditorState.tabSize.of(this.outer.state.tabSize),
        EditorView.editorAttributes.of({ style: "font-size: inherit" }),
        EditorView.contentAttributes.of({
          tabindex: "0",
          "aria-readonly": "true",
          "aria-label": fileName ? `${fileName}, read only` : "Code",
        }),
      ],
    });
  }

  private renderList(label: string) {
    const { places } = this.content;
    const list = h("div", {
      className: "cm-peek-list",
      role: "listbox",
      tabIndex: 0,
      ariaLabel: label,
    });
    const listed = places.slice(0, MAX_LISTED);
    for (const [path, indexes] of byFile(listed)) {
      const group = h("div", { role: "group", ariaLabel: path });
      const folder = path.slice(0, -nameOf(path).length - 1);
      group.append(
        h(
          "div",
          { className: "cm-peek-file", title: path, ariaHidden: "true" },
          h("span", { className: "cm-peek-file-name" }, nameOf(path)),
          h("span", { className: "cm-peek-folder" }, folder),
        ),
      );
      for (const index of indexes) {
        const { before, match, after } = linePreview(places[index]);
        const option = h(
          "div",
          {
            id: `${this.id}-${index}`,
            className: "cm-peek-place",
            role: "option",
            onclick: () => this.select(index),
            ondblclick: () => this.open(),
          },
          h(
            "span",
            { className: "cm-peek-number" },
            String(places[index].line),
          ),
          h(
            "span",
            { className: "cm-peek-text" },
            before,
            h("mark", {}, match),
            after,
          ),
        );
        this.options.set(index, option);
        group.append(option);
      }
      list.append(group);
    }
    if (places.length > MAX_LISTED) {
      list.append(
        h(
          "p",
          { className: "cm-peek-more" },
          `The first ${MAX_LISTED} of ${places.length}.`,
        ),
      );
    }
    return list;
  }

  private select(index: number) {
    const { content, list } = this;
    content.selected = index;
    const { place } = this;
    this.title.textContent = `${place.path}:${place.line}`;
    this.title.title = place.path;
    this.openButton.hidden = place.external;
    for (const [at, option] of this.options) {
      option.ariaSelected = String(at === index);
    }
    const option = this.options.get(index);
    if (list && option) {
      list.setAttribute("aria-activedescendant", option.id);
      this.revealOption();
    }
    void this.show(place);
  }

  /** Only the list scrolls, never the editor around it. */
  private revealOption() {
    const { list } = this;
    const option = this.options.get(this.content.selected);
    if (!list || !option) return;
    const { offsetTop: top, offsetHeight: height } = option;
    if (top < list.scrollTop + height) {
      list.scrollTop = top - height;
    } else if (top + height > list.scrollTop + list.clientHeight) {
      list.scrollTop = top + height - list.clientHeight;
    }
  }

  private async show(place: PeekPlace) {
    if (this.shown === place.path) {
      this.reveal(place);
      return;
    }
    const text = await this.content.read(place).catch(() => null);
    if (this.gone || this.place !== place) return;
    this.shown = text === null ? null : place.path;
    this.note.textContent =
      text === null ? "This file can't be read right now." : "";
    this.dom.classList.toggle("cm-peek-unread", text === null);
    if (text === null) return;
    this.code.setState(this.stateOf(text, place.path));
    this.reveal(place);

    const language = getLanguage(nameOf(place.path));
    if (getLoadedLanguage(language)) return;
    const extension = await loadLanguage(language);
    if (this.gone || this.shown !== place.path) return;
    this.code.dispatch({ effects: this.language.reconfigure(extension) });
  }

  private reveal(place: PeekPlace) {
    const { from } = rangeOf(this.code.state.doc, place);
    this.code.dispatch({
      effects: [
        setTarget.of(place),
        EditorView.scrollIntoView(from, { y: "center" }),
      ],
    });
  }

  private open(place = this.place) {
    if (place.external) return;
    closePeek(this.outer);
    this.content.open(place);
  }

  /** Opens the file at the line that was double-clicked. */
  private openAt(event: MouseEvent) {
    const position = this.code.posAtCoords({
      x: event.clientX,
      y: event.clientY,
    });
    if (position === null || this.shown === null) return;
    const line = this.code.state.doc.lineAt(position);
    const { place } = this;
    this.open(
      line.number === place.line
        ? place
        : {
            ...place,
            line: line.number,
            column: position - line.from,
            length: 0,
          },
    );
  }

  private keydown(event: KeyboardEvent) {
    if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) {
      return;
    }
    const target = event.target as Element;
    if (event.key === "Escape") {
      closePeek(this.outer);
    } else if (event.key === "Enter" && !target.closest("button")) {
      this.open();
    } else if (target === this.list) {
      const order = [...this.options.keys()];
      const last = order.length - 1;
      const at = order.indexOf(this.content.selected);
      const next = {
        ArrowDown: Math.min(last, at + 1),
        ArrowUp: Math.max(0, at - 1),
        Home: 0,
        End: last,
      }[event.key];
      if (next === undefined) return;
      this.select(order[next]);
    } else return;
    event.preventDefault();
    event.stopPropagation();
  }
}

const panels = new WeakMap<HTMLElement, PeekPanel>();

class PeekWidget extends WidgetType {
  constructor(
    readonly content: PeekContent,
    readonly height: number,
  ) {
    super();
  }
  eq(other: PeekWidget) {
    return other.content === this.content;
  }
  get estimatedHeight() {
    return this.height;
  }
  toDOM(view: EditorView) {
    const panel = new PeekPanel(view, this.content, this.height);
    panels.set(panel.dom, panel);
    return panel.dom;
  }
  destroy(dom: HTMLElement) {
    panels.get(dom)?.destroy();
    panels.delete(dom);
  }
  /** Keys and clicks in the panel are its own. */
  ignoreEvent() {
    return true;
  }
}

interface Peek {
  widget: PeekWidget;
  position: number;
}

const setPeek = StateEffect.define<Peek | null>();

/** Exported for its tests. */
export const peekField = StateField.define<Peek | null>({
  create: () => null,
  update(peek, tr) {
    let next = peek;
    if (next && tr.docChanged) {
      next = { ...next, position: tr.changes.mapPos(next.position) };
    }
    for (const effect of tr.effects) {
      if (effect.is(setPeek)) next = effect.value;
    }
    return next;
  },
  provide: (field) =>
    EditorView.decorations.compute([field, "doc"], (state) => {
      const peek = state.field(field);
      if (!peek) return Decoration.none;
      const { doc } = state;
      const { pos, side } = blockUnder(doc, doc.lineAt(peek.position));
      return Decoration.set(
        Decoration.widget({ widget: peek.widget, block: true, side }).range(
          pos,
        ),
      );
    }),
});

export const closePeek = (view: EditorView) => {
  if (!view.state.field(peekField, false)) return false;
  view.dispatch({ effects: setPeek.of(null) });
  view.focus();
  return true;
};

/** Scrolls just enough to show the line with the whole panel under it. */
const revealPanel = (view: EditorView, height: number) =>
  view.requestMeasure({
    key: peekField,
    read: () => {
      const peek = view.state.field(peekField, false);
      if (!peek) return null;
      const { scrollTop, clientHeight } = view.scrollDOM;
      const line = view.lineBlockAt(peek.position);
      const lineHeight = view.defaultLineHeight;
      const top = line.top + view.documentPadding.top;
      const missing = top + lineHeight + height - (scrollTop + clientHeight);
      const spare = top - scrollTop - 3 * lineHeight;
      return Math.min(missing, spare);
    },
    write: (by) => {
      if (by && by > 0) view.scrollDOM.scrollTop += by;
      const dom = view.contentDOM.querySelector<HTMLElement>(".cm-peek");
      if (dom) panels.get(dom)?.focus();
    },
  });

/** Opens the panel under `content.position`; asked for again, closes it. */
export const openPeek = (view: EditorView, content: PeekContent) => {
  const { doc } = view.state;
  const position = Math.min(content.position, doc.length);
  const current = view.state.field(peekField, false);
  if (
    current &&
    current.widget.content.kind === content.kind &&
    current.position === position
  ) {
    closePeek(view);
    return;
  }
  const { min, max, share } = HEIGHT;
  const height = Math.round(
    Math.min(max, Math.max(min, view.scrollDOM.clientHeight * share)),
  );
  view.dispatch({
    effects: [
      setPeek.of({ widget: new PeekWidget(content, height), position }),
      EditorView.scrollIntoView(position),
    ],
  });
  revealPanel(view, height);
};

/** Code from elsewhere shown under the line that uses it. */
export const peek = [
  peekField,
  peekTheme,
  Prec.high(keymap.of([{ key: "Escape", run: closePeek }])),
];
