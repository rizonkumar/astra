import {
  SearchQuery,
  closeSearchPanel,
  findNext,
  findPrevious,
  getSearchQuery,
  openSearchPanel,
  replaceAll,
  replaceNext,
  search,
  selectMatches,
  setSearchQuery,
} from "@codemirror/search";
import type { EditorState, Extension } from "@codemirror/state";
import {
  EditorView,
  keymap,
  runScopeHandlers,
  type Command,
  type Panel,
  type ViewUpdate,
} from "@codemirror/view";

import { h, isApplePlatform, svgIcon } from "./dom";

/** Matches counted for "3 of 12"; past this the count reads "10000+". */
const MAX_COUNTED = 10_000;

const ICON = {
  up: "m5 12 7-7 7 7M12 19V5",
  down: "M12 5v14m7-7-7 7-7-7",
  close: "M18 6 6 18M6 6l12 12",
  expand: "m9 18 6-6-6-6",
};

/** Whether the replace row is shown; kept for the session, like VS Code. */
let replaceShown = false;

const panels = new WeakMap<EditorView, FindPanel>();

const keyLabel = (keys: string[]) =>
  isApplePlatform() ? keys.join("") : keys.join("+").replace("⌘", "Ctrl");

/** Every match of `query` (up to the cap), as sorted start/end offsets. */
export const countMatches = (
  query: SearchQuery,
  state: EditorState,
  cap = MAX_COUNTED,
) => {
  const from: number[] = [];
  const to: number[] = [];
  if (!query.valid) return { from, to, capped: false };
  const cursor = query.getCursor(state);
  for (let next = cursor.next(); !next.done; next = cursor.next()) {
    if (from.length >= cap) return { from, to, capped: true };
    from.push(next.value.from);
    to.push(next.value.to);
  }
  return { from, to, capped: false };
};

/** The 1-based index of the match the selection is on, or 0. */
export const currentMatch = (
  matches: { from: number[]; to: number[] },
  selFrom: number,
  selTo: number,
) => {
  let low = 0;
  let high = matches.from.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const start = matches.from[middle];
    if (start < selFrom) low = middle + 1;
    else if (start > selFrom) high = middle - 1;
    else return matches.to[middle] === selTo ? middle + 1 : 0;
  }
  return 0;
};

/** The text for the count: "No results", "3 of 12", "12 results". */
export const countLabel = (total: number, current: number, capped: boolean) => {
  if (total === 0) return "No results";
  const all = capped ? `${total}+` : String(total);
  if (current > 0) return `${current} of ${all}`;
  return `${all} ${total === 1 ? "result" : "results"}`;
};

/**
 * VS Code's find widget in Flint's chrome: a compact card at the top right
 * of the editor with the query, case / word / regexp toggles, a match count,
 * previous / next / close, and a replace row that folds away.
 */
class FindPanel implements Panel {
  dom: HTMLElement;
  top = true;
  private query: SearchQuery;
  private readonly searchField: HTMLInputElement;
  private readonly replaceField: HTMLInputElement;
  private readonly caseToggle: HTMLButtonElement;
  private readonly wordToggle: HTMLButtonElement;
  private readonly regexpToggle: HTMLButtonElement;
  private readonly expandButton: HTMLButtonElement;
  private readonly replaceRow: HTMLElement;
  private readonly count: HTMLElement;
  private matches = { from: [] as number[], to: [] as number[], capped: false };
  private frame = 0;
  /** One tooltip for the widget, hung below it so it never covers a field. */
  private readonly tipEl = h("div", { className: "cm-find-tip" });

  constructor(private readonly view: EditorView) {
    this.query = getSearchQuery(view.state);
    const readOnly = view.state.readOnly;

    this.searchField = this.field("Find", this.query.search, true);
    this.replaceField = this.field("Replace", this.query.replace, false);
    this.caseToggle = this.toggle("Aa", "Match case", ["⌥", "C"]);
    this.wordToggle = this.toggle("ab", "Match whole word", ["⌥", "W"]);
    this.wordToggle.classList.add("cm-find-word");
    this.regexpToggle = this.toggle(".*", "Use regular expression", ["⌥", "R"]);
    this.count = h("span", { className: "cm-find-count" });
    this.count.setAttribute("aria-live", "polite");

    this.expandButton = this.iconButton(
      ICON.expand,
      "Toggle replace",
      ["⌥", "⌘", "F"],
      () => this.showReplace(!replaceShown, true),
    );
    this.expandButton.classList.add("cm-find-expand");

    const findRow = h(
      "div",
      { className: "cm-find-row" },
      h(
        "div",
        { className: "cm-find-field" },
        this.searchField,
        this.caseToggle,
        this.wordToggle,
        this.regexpToggle,
      ),
      this.count,
      this.iconButton(ICON.up, "Previous match", ["⇧", "Enter"], () =>
        findPrevious(view),
      ),
      this.iconButton(ICON.down, "Next match", ["Enter"], () => findNext(view)),
      this.iconButton(ICON.close, "Close", ["Esc"], () =>
        closeSearchPanel(view),
      ),
    );

    this.replaceRow = h(
      "div",
      { className: "cm-find-row cm-find-replace-row" },
      h("div", { className: "cm-find-field" }, this.replaceField),
      this.textButton("Replace", ["Enter"], () => replaceNext(view)),
      this.textButton("Replace all", ["⌘", "Enter"], () => replaceAll(view)),
    );

    this.dom = h(
      "div",
      {
        className: "cm-find",
        role: "search",
        ariaLabel: "Find and replace",
        onkeydown: (event: KeyboardEvent) => this.keydown(event),
      },
      ...(readOnly ? [] : [this.expandButton]),
      h(
        "div",
        { className: "cm-find-rows" },
        findRow,
        ...(readOnly ? [] : [this.replaceRow]),
      ),
      this.tipEl,
    );
    this.tipEl.setAttribute("aria-hidden", "true");
    this.dom.addEventListener("pointerover", (event) =>
      this.showTip(event.target),
    );
    this.dom.addEventListener("pointerleave", () => this.hideTip());
    this.dom.addEventListener("focusin", (event) =>
      this.showTip(event.target, true),
    );
    this.dom.addEventListener("focusout", () => this.hideTip());
    this.syncToggles();
    this.showReplace(replaceShown && !readOnly, false);
    panels.set(view, this);
    this.scheduleCount();
  }

  mount() {
    this.searchField.select();
  }

  destroy() {
    cancelAnimationFrame(this.frame);
    panels.delete(this.view);
  }

  update(update: ViewUpdate) {
    let queryChanged = false;
    for (const tr of update.transactions) {
      for (const effect of tr.effects) {
        if (effect.is(setSearchQuery) && !effect.value.eq(this.query)) {
          this.setQuery(effect.value);
          queryChanged = true;
        }
      }
    }
    if (queryChanged || update.docChanged) this.scheduleCount();
    else if (update.selectionSet) this.renderCount();
  }

  /** Opens the replace row (focusing its field) or folds it away. */
  showReplace(show: boolean, focus: boolean) {
    if (this.view.state.readOnly) return;
    replaceShown = show;
    this.replaceRow.hidden = !show;
    this.expandButton.ariaExpanded = String(show);
    this.expandButton.classList.toggle("cm-find-expanded", show);
    if (focus) (show ? this.replaceField : this.searchField).select();
  }

  private field(label: string, value: string, main: boolean) {
    const input = h("input", {
      type: "text",
      value,
      placeholder: label,
      ariaLabel: label,
      name: label.toLowerCase(),
      autocomplete: "off",
      spellcheck: false,
      className: "cm-find-input",
      oninput: () => this.commit(),
    });
    input.setAttribute("form", "");
    if (main) input.setAttribute("main-field", "true");
    return input;
  }

  private tip<T extends HTMLElement>(
    element: T,
    label: string,
    keys: string[],
  ): T {
    element.ariaLabel = label;
    element.dataset.tip = `${label} (${keyLabel(keys)})`;
    // Keep the editor's selection: clicking a control mustn't blur the query.
    element.addEventListener("mousedown", (event) => event.preventDefault());
    return element;
  }

  private toggle(text: string, label: string, keys: string[]) {
    const button = h(
      "button",
      {
        type: "button",
        className: "cm-find-toggle",
        onclick: () => {
          button.ariaPressed = String(button.ariaPressed !== "true");
          this.commit();
        },
      },
      text,
    );
    return this.tip(button, label, keys);
  }

  private iconButton(
    path: string,
    label: string,
    keys: string[],
    run: () => void,
  ) {
    const button = h(
      "button",
      { type: "button", className: "cm-find-icon", onclick: run },
      svgIcon(path, "cm-find-svg"),
    );
    return this.tip(button, label, keys);
  }

  private textButton(label: string, keys: string[], run: () => void) {
    const button = h(
      "button",
      { type: "button", className: "cm-find-button", onclick: run },
      label,
    );
    return this.tip(button, label, keys);
  }

  private pressed(button: HTMLButtonElement) {
    return button.ariaPressed === "true";
  }

  private syncToggles() {
    this.caseToggle.ariaPressed = String(this.query.caseSensitive);
    this.wordToggle.ariaPressed = String(this.query.wholeWord);
    this.regexpToggle.ariaPressed = String(this.query.regexp);
  }

  private commit() {
    const query = new SearchQuery({
      search: this.searchField.value,
      caseSensitive: this.pressed(this.caseToggle),
      wholeWord: this.pressed(this.wordToggle),
      regexp: this.pressed(this.regexpToggle),
      replace: this.replaceField.value,
    });
    if (query.eq(this.query)) return;
    this.query = query;
    this.view.dispatch({ effects: setSearchQuery.of(query) });
    this.scheduleCount();
  }

  private setQuery(query: SearchQuery) {
    this.query = query;
    if (this.searchField.value !== query.search) {
      this.searchField.value = query.search;
    }
    if (this.replaceField.value !== query.replace) {
      this.replaceField.value = query.replace;
    }
    this.syncToggles();
  }

  /** Counting walks the document, so it runs once per frame at most. */
  private scheduleCount() {
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => {
      this.matches = countMatches(this.query, this.view.state);
      this.renderCount();
    });
  }

  private renderCount() {
    const { search, valid, regexp } = this.query;
    let text = "";
    if (search && !valid && regexp) text = "Invalid pattern";
    else if (search) {
      const { from, to } = this.view.state.selection.main;
      text = countLabel(
        this.matches.from.length,
        currentMatch(this.matches, from, to),
        this.matches.capped,
      );
    }
    this.count.textContent = text;
    this.dom.classList.toggle(
      "cm-find-empty",
      !!search && this.matches.from.length === 0,
    );
  }

  /** Shows the hovered (or keyboard-focused) control's tip under the widget,
   *  lined up with the control and kept inside the widget's width. */
  private showTip(target: EventTarget | null, fromFocus = false) {
    const control =
      target instanceof Element
        ? target.closest<HTMLElement>("[data-tip]")
        : null;
    if (!control || !this.dom.contains(control)) {
      if (!fromFocus) this.hideTip();
      return;
    }
    if (fromFocus && !control.matches(":focus-visible")) return;
    const tip = this.tipEl;
    tip.textContent = control.dataset.tip ?? "";
    const panel = this.dom.getBoundingClientRect();
    const left = control.getBoundingClientRect().left - panel.left;
    tip.style.left = `${Math.max(0, Math.min(left, panel.width - tip.offsetWidth))}px`;
    tip.classList.add("cm-find-tip-shown");
  }

  private hideTip() {
    this.tipEl.classList.remove("cm-find-tip-shown");
  }

  private keydown(event: KeyboardEvent) {
    const { view } = this;
    if (runScopeHandlers(view, event, "search-panel")) {
      event.preventDefault();
      return;
    }
    // Option changes the typed character on a Mac, so read the key's code.
    if (event.altKey && !event.metaKey && !event.ctrlKey) {
      const toggle = {
        KeyC: this.caseToggle,
        KeyW: this.wordToggle,
        KeyR: this.regexpToggle,
      }[event.code];
      if (toggle) {
        event.preventDefault();
        toggle.click();
        return;
      }
    }
    if (event.key !== "Enter") return;
    event.preventDefault();
    const mod = isApplePlatform() ? event.metaKey : event.ctrlKey;
    if (event.target === this.replaceField) {
      if (mod) replaceAll(view);
      else replaceNext(view);
    } else if (event.altKey) {
      selectMatches(view);
      view.focus();
    } else if (event.shiftKey) {
      findPrevious(view);
    } else {
      findNext(view);
    }
  }
}

/** ⌥⌘F: open the find widget with its replace row, focused on Replace. */
export const openReplacePanel: Command = (view) => {
  if (view.state.readOnly) return openSearchPanel(view);
  openSearchPanel(view);
  panels.get(view)?.showReplace(true, true);
  return true;
};

const findTheme = EditorView.theme({
  // The widget floats over the code; its panel strip takes no room.
  ".cm-panels.cm-panels-top:has(> .cm-find)": {
    border: "none",
    backgroundColor: "transparent",
    height: "0",
  },
  ".cm-panel.cm-find": {
    position: "absolute",
    top: "8px",
    right: "calc(var(--cm-minimap-width, 0px) + 16px)",
    width: "min(420px, calc(100% - 24px))",
    display: "flex",
    alignItems: "flex-start",
    gap: "2px",
    padding: "4px",
    borderRadius: "10px",
    border: "1px solid var(--border)",
    backgroundColor: "var(--popover)",
    color: "var(--popover-foreground)",
    boxShadow: "var(--shadow-overlay)",
    fontFamily: "var(--font-sans)",
    containerType: "inline-size",
  },
  ".cm-find-rows": {
    flex: "1",
    minWidth: "0",
    display: "flex",
    flexDirection: "column",
    gap: "4px",
  },
  ".cm-find-row": {
    display: "flex",
    alignItems: "center",
    gap: "2px",
    minWidth: "0",
  },
  ".cm-find-row[hidden]": { display: "none" },
  ".cm-find-field": {
    flex: "1",
    minWidth: "0",
    height: "28px",
    display: "flex",
    alignItems: "center",
    gap: "1px",
    paddingRight: "2px",
    marginRight: "2px",
    borderRadius: "6px",
    border: "1px solid var(--input)",
    backgroundColor: "color-mix(in oklab, var(--muted) 40%, transparent)",
    transition: "border-color 120ms ease, background-color 120ms ease",
  },
  // Same as the app's Input: a quiet border that takes the ring colour.
  ".cm-find-field:hover": {
    borderColor:
      "color-mix(in oklab, var(--muted-foreground) 40%, transparent)",
  },
  ".cm-find-field:focus-within": {
    borderColor: "var(--ring)",
    backgroundColor: "var(--background)",
  },
  ".cm-find-empty .cm-find-row:first-child .cm-find-field": {
    borderColor: "var(--destructive)",
  },
  ".cm-panel input.cm-find-input": {
    flex: "1",
    minWidth: "0",
    height: "100%",
    padding: "0 8px",
    border: "none",
    outline: "none",
    background: "transparent",
    color: "var(--foreground)",
    fontFamily: "var(--font-mono)",
    fontSize: "12px",
  },
  ".cm-find-input::placeholder": { color: "var(--muted-foreground)" },
  ".cm-find-toggle, .cm-find-icon, .cm-find-button": {
    position: "relative",
    flexShrink: "0",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    border: "none",
    borderRadius: "6px",
    background: "transparent",
    color: "var(--muted-foreground)",
    cursor: "pointer",
    transition: "background-color 120ms ease, color 120ms ease",
  },
  ".cm-find-toggle": {
    width: "22px",
    height: "22px",
    borderRadius: "4px",
    fontFamily: "var(--font-mono)",
    fontSize: "11px",
    lineHeight: "1",
  },
  ".cm-find-word": {
    textDecoration: "underline",
    textUnderlineOffset: "3px",
  },
  ".cm-find-icon": { width: "28px", height: "28px" },
  ".cm-find-button": {
    height: "28px",
    padding: "0 8px",
    fontSize: "12px",
    fontWeight: "500",
    color: "var(--foreground)",
  },
  ".cm-find-svg": { width: "16px", height: "16px" },
  ".cm-find-expand .cm-find-svg": { transition: "transform 120ms ease" },
  ".cm-find-expanded .cm-find-svg": { transform: "rotate(90deg)" },
  ".cm-find-toggle:hover, .cm-find-icon:hover, .cm-find-button:hover": {
    backgroundColor: "var(--muted)",
    color: "var(--foreground)",
  },
  ".cm-find-toggle[aria-pressed=true]": {
    backgroundColor: "color-mix(in oklab, var(--foreground) 16%, transparent)",
    color: "var(--foreground)",
  },
  ".cm-find-toggle:focus-visible, .cm-find-icon:focus-visible, .cm-find-button:focus-visible":
    {
      outline: "2px solid var(--ring)",
      outlineOffset: "-2px",
    },
  ".cm-find-count": {
    flexShrink: "0",
    minWidth: "64px",
    padding: "0 6px",
    color: "var(--muted-foreground)",
    fontSize: "11.5px",
    fontVariantNumeric: "tabular-nums",
    whiteSpace: "nowrap",
    textAlign: "center",
  },
  ".cm-find-empty .cm-find-count": { color: "var(--foreground)" },
  ".cm-find-tip": {
    position: "absolute",
    top: "calc(100% + 6px)",
    left: "0",
    zIndex: "20",
    whiteSpace: "nowrap",
    padding: "3px 7px",
    borderRadius: "6px",
    border: "1px solid var(--border)",
    backgroundColor: "var(--popover)",
    color: "var(--popover-foreground)",
    boxShadow: "var(--shadow-overlay)",
    font: "500 11px/16px var(--font-sans)",
    pointerEvents: "none",
    opacity: "0",
    visibility: "hidden",
    transition: "opacity 120ms ease, visibility 0s linear 120ms",
  },
  ".cm-find-tip-shown": {
    opacity: "1",
    visibility: "visible",
    transition: "opacity 120ms ease 400ms, visibility 0s linear 400ms",
  },
  // Narrow editors: the count gives way before the query does.
  "@container (max-width: 300px)": {
    ".cm-find-count": { display: "none" },
  },
  "@media (prefers-reduced-motion: reduce)": {
    ".cm-find-expand .cm-find-svg": { transition: "none" },
    ".cm-find-tip, .cm-find-tip-shown": { transition: "none" },
  },
});

/** The search extension with Flint's find widget, ⌥⌘F for replace. */
export const findWidget: Extension = [
  search({ top: true, createPanel: (view) => new FindPanel(view) }),
  keymap.of([
    { key: "Mod-Alt-f", run: openReplacePanel, scope: "editor search-panel" },
  ]),
  findTheme,
];
