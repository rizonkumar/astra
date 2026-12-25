import { syntaxTree } from "@codemirror/language";
import {
  Facet,
  StateEffect,
  StateField,
  type EditorState,
  type Extension,
  type Range,
} from "@codemirror/state";
import {
  closeHoverTooltips,
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view";

import { h } from "@/features/editor/extensions/dom";

import { hasColors, scanColors, type WrittenColor } from "../lib/color-scan";
import { parseColor, writeColor, type Rgba } from "../lib/color-text";
import { useColorPicker } from "../store/use-color-picker";
import {
  getStyleSession,
  requestStylesheets,
  useStylesStore,
} from "../store/use-styles-store";

const RESOLVE_DELAY_MS = 150;

const painted = new Map<string, boolean>();
/** Whether the browser can paint it: a variable can hold anything. */
const isPaintable = (css: string) => {
  let known = painted.get(css);
  if (known === undefined) {
    if (painted.size > 2_000) painted.clear();
    known = typeof CSS === "undefined" || CSS.supports("color", css);
    painted.set(css, known);
  }
  return known;
};

/* ────────────────────────────── The picker ────────────────────────────── */

interface Picked {
  from: number;
  to: number;
  /** Shown in its swatch until it is written. */
  draft: string | null;
}

const setPicked = StateEffect.define<Picked | null>();

/** Where the colour in the picker is, through edits around it. */
const pickedColor = StateField.define<Picked | null>({
  create: () => null,
  update(picked, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setPicked)) return effect.value;
    }
    if (!picked || !tr.docChanged) return picked;
    const from = tr.changes.mapPos(picked.from, 1);
    const to = tr.changes.mapPos(picked.to, -1);
    return from < to ? { ...picked, from, to } : null;
  },
});

/** `color` the way the picked one is written. */
export const spellColor = (color: Rgba) => {
  const { pick } = useColorPicker.getState();
  if (!pick) return "";
  const text = writeColor(color, pick.color);
  return pick.inClass ? text.replaceAll(" ", "_") : text;
};

/** Where the picker points to; null once the colour is out of sight. */
export const pickedRect = (view: EditorView): DOMRect | null => {
  const picked = view.state.field(pickedColor, false);
  const start = picked && view.coordsAtPos(picked.from, 1);
  if (!start) return null;
  return new DOMRect(start.left, start.top, 0, start.bottom - start.top);
};

/** Paints the swatch with a colour that isn't in the text yet. */
export const previewColor = (color: Rgba) => {
  const { pick } = useColorPicker.getState();
  const picked = pick?.view.state.field(pickedColor, false);
  if (!pick || !picked) return;
  const draft = writeColor(color, pick.color);
  if (draft === picked.draft) return;
  pick.view.dispatch({ effects: setPicked.of({ ...picked, draft }) });
};

/**
 * Closes the picker. With `color`, that is written first, as one step to
 * undo; false when the text there changed in the meantime.
 */
export const endPicking = (color: Rgba | null) => {
  const { pick } = useColorPicker.getState();
  if (!pick) return true;
  const { view, text } = pick;
  const insert = color && spellColor(color);
  useColorPicker.setState({ pick: null });
  if (!view.dom.isConnected) return true;
  const { state } = view;
  const picked = state.field(pickedColor, false);
  const effects = setPicked.of(null);
  if (insert === null || insert === text) {
    view.dispatch({ effects });
    return true;
  }
  const isThere =
    picked &&
    !state.readOnly &&
    state.sliceDoc(picked.from, picked.to) === text;
  view.dispatch({
    effects,
    ...(isThere && {
      changes: { from: picked.from, to: picked.to, insert },
      userEvent: "input.color",
    }),
  });
  return Boolean(isThere);
};

const pick = (view: EditorView, { from, to, css, inClass }: WrittenColor) => {
  const color = parseColor(css);
  if (!color) return false;
  const { pick: open } = useColorPicker.getState();
  if (open) endPicking(null);
  view.dispatch({
    effects: [setPicked.of({ from, to, draft: null }), closeHoverTooltips],
  });
  useColorPicker.setState({
    pick: {
      view,
      text: view.state.sliceDoc(from, to),
      color,
      inClass: inClass ?? false,
    },
  });
  return true;
};

const colorsOnLine = (state: EditorState, fileName: string, at: number) => {
  const { from, to } = state.doc.lineAt(at);
  // A long line is one of generated code; its near part is enough.
  return scanColors(state, fileName, [
    { from: Math.max(from, at - 2_000), to: Math.min(to, at + 2_000) },
  ]);
};

/** The colour the cursor is in, else the next one on its line, or the last. */
export const colorNear = (state: EditorState, fileName: string) => {
  const { head } = state.selection.main;
  const found = colorsOnLine(state, fileName, head).filter(
    ({ css }) => parseColor(css) !== null,
  );
  return found.find(({ to }) => to >= head) ?? found.at(-1) ?? null;
};

const fileOf = Facet.define<string, string>({ combine: ([name]) => name });

/** Opens the picker for the colour at the cursor; false when there is none. */
export const editColor = (view: EditorView) => {
  const fileName = view.state.facet(fileOf);
  if (!fileName || view.state.readOnly) return false;
  const found = colorNear(view.state, fileName);
  if (!found) return false;
  view.dispatch({
    selection: { anchor: found.from },
    scrollIntoView: true,
  });
  return pick(view, found);
};

/* ────────────────────────────── The swatches ────────────────────────────── */

/** The colour before its text; one written out can be changed with a click. */
class Swatch extends WidgetType {
  constructor(
    private readonly css: string,
    /** Its text, when that can be changed. */
    private readonly text: string | null,
  ) {
    super();
  }

  eq(other: Swatch) {
    return other.css === this.css && other.text === this.text;
  }

  /** The picker stays with its swatch while the colour in it changes. */
  updateDOM(dom: HTMLElement, _: EditorView, from: Swatch) {
    if (from.text !== this.text) return false;
    dom.style.setProperty("--swatch", this.css);
    return true;
  }

  toDOM(view: EditorView) {
    const swatch = h(this.text === null ? "span" : "button", {
      className: "cm-swatch",
    });
    swatch.style.setProperty("--swatch", this.css);
    if (this.text === null) {
      swatch.setAttribute("aria-hidden", "true");
      return swatch;
    }
    const button = swatch as HTMLButtonElement;
    button.type = "button";
    // The palette's "Edit colour" is the way there by keyboard.
    button.tabIndex = -1;
    button.title = "Change colour";
    button.setAttribute("aria-label", `Change ${this.text}`);
    button.setAttribute("aria-haspopup", "dialog");
    // What the line means isn't asked here, and would cover the picker.
    button.addEventListener("mousemove", (event) => event.stopPropagation());
    // The cursor stays where it is.
    button.addEventListener("mousedown", (event) => event.preventDefault());
    button.addEventListener("click", () => {
      const at = view.posAtDOM(button);
      const found = colorsOnLine(view.state, view.state.facet(fileOf), at).find(
        ({ from }) => from === at,
      );
      if (found) pick(view, found);
    });
    return button;
  }

  ignoreEvent() {
    return true;
  }
}

/** Marks colours found elsewhere, such as those of Tailwind's classes. */
export const swatch = (css: string, at: number): Range<Decoration> =>
  Decoration.widget({ widget: new Swatch(css, null), side: -1 }).range(at);

const resolved = StateEffect.define<null>();

const swatches = (fileName: string) =>
  ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      /** Values with variables in them, and what these stand for. */
      private values = new Map<string, string | null>();
      private missing = new Set<string>();
      private timer: ReturnType<typeof setTimeout> | undefined;
      private release: (() => void) | undefined;
      private readonly stop: () => void;
      private gone = false;

      constructor(private readonly view: EditorView) {
        this.attach();
        this.stop = useStylesStore.subscribe((state, previous) => {
          if (state.session !== previous.session) this.attach();
        });
        this.decorations = this.build();
      }

      /** Variables may stand for something else once a stylesheet changes. */
      private attach() {
        this.release?.();
        this.release = getStyleSession()?.subscribe(() => {
          for (const css of this.values.keys()) this.missing.add(css);
          this.resolveSoon();
        });
        if (this.missing.size > 0) this.resolveSoon();
      }

      update(update: ViewUpdate) {
        if (
          update.docChanged ||
          update.viewportChanged ||
          syntaxTree(update.startState) !== syntaxTree(update.state) ||
          update.startState.readOnly !== update.state.readOnly ||
          update.startState.field(pickedColor) !==
            update.state.field(pickedColor) ||
          update.transactions.some(({ effects }) =>
            effects.some((effect) => effect.is(resolved)),
          )
        ) {
          this.decorations = this.build();
        }
      }

      private build() {
        const { state, visibleRanges } = this.view;
        const picked = state.field(pickedColor);
        const marks = scanColors(state, fileName, visibleRanges).flatMap(
          ({ from, to, css }) => {
            const color = css.includes("var(") ? this.colorFor(css) : css;
            if (!color || !isPaintable(color)) return [];
            const text =
              state.readOnly || !parseColor(css)
                ? null
                : state.sliceDoc(from, to);
            const shown = (picked?.from === from && picked.draft) || color;
            return Decoration.widget({
              widget: new Swatch(shown, text),
              side: -1,
            }).range(from);
          },
        );
        return Decoration.set(marks);
      }

      private colorFor(css: string) {
        const known = this.values.get(css);
        if (known === undefined && !this.missing.has(css)) {
          this.missing.add(css);
          this.resolveSoon();
        }
        return known ?? null;
      }

      private resolveSoon() {
        clearTimeout(this.timer);
        this.timer = setTimeout(() => void this.resolve(), RESOLVE_DELAY_MS);
      }

      private async resolve() {
        const session = getStyleSession();
        // Tried again once that has started.
        if (!session) requestStylesheets();
        const wanted = [...this.missing];
        if (!session || wanted.length === 0) return;
        const found = await session
          .call("resolveValues", wanted)
          .catch(() => null);
        if (this.gone || !found) return;
        wanted.forEach((css, index) => {
          this.missing.delete(css);
          const value = found[index];
          this.values.set(css, value.includes("var(") ? null : value);
        });
        this.view.dispatch({ effects: resolved.of(null) });
      }

      destroy() {
        this.gone = true;
        clearTimeout(this.timer);
        this.stop();
        this.release?.();
        const { pick } = useColorPicker.getState();
        if (pick?.view === this.view) useColorPicker.setState({ pick: null });
      }
    },
    { decorations: (plugin) => plugin.decorations },
  );

/** Swatches beside the colours written in a file, and a picker for them. */
export const colorSwatches = (fileName: string): Extension =>
  hasColors(fileName)
    ? [fileOf.of(fileName), pickedColor, swatches(fileName)]
    : [];
