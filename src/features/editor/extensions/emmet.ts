import { snippet } from "@codemirror/autocomplete";
import { isolateHistory } from "@codemirror/commands";
import { indentUnit, syntaxTree } from "@codemirror/language";
import {
  EditorSelection,
  type EditorState,
  type Extension,
  type Transaction,
} from "@codemirror/state";
import { keymap, ViewPlugin } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";

import { TAGS } from "../lib/emmet-tags";

type Emmet = typeof import("emmet");
type Kind = "html" | "jsx" | "css";

const KINDS: Record<string, Kind> = {
  html: "html",
  htm: "html",
  svg: "html",
  jsx: "jsx",
  tsx: "jsx",
  js: "jsx",
  css: "css",
  scss: "css",
  less: "css",
};

/** The abbreviations a file can use; null for none. */
export const emmetKind = (fileName: string): Kind | null =>
  KINDS[/\.(\w+)$/.exec(fileName)?.[1].toLowerCase() ?? ""] ?? null;

let emmet: Emmet | null = null;
let loading: Promise<Emmet> | null = null;

/** Fetched with the first file that can use it. */
export const loadEmmet = () => {
  loading ??= import("emmet").then((module) => (emmet = module));
  loading.catch(() => {
    loading = null;
  });
  return loading;
};

interface Abbreviation {
  from: number;
  to: number;
  /** The editor's own snippet for what it stands for. */
  template: string;
}

const MAX_LENGTH = 300;
/** `li*5000` is a slip of the finger, and would freeze the page. */
const MAX_REPEAT = 200;

/** `${…}` marks where to type next; other braces are the code's own. */
const output = {
  "output.field": (index: number, placeholder: string) =>
    placeholder ? `\${${index}:${escape(placeholder)}}` : `\${${index}}`,
  "output.text": (text: string) => escape(text),
};
const escape = (text: string) => text.replace(/[{}]/g, "\\$&");

const ancestors = function* (state: EditorState, position: number) {
  let node: SyntaxNode | null = syntaxTree(state).resolveInner(position, 1);
  for (; node; node = node.parent) yield node.name;
};

/* ─────────────────────────────── Markup ─────────────────────────────── */

/** Places in HTML and JSX that hold no elements. */
const NO_MARKUP =
  /^(?:.*Comment|.*String|RegExp|OpenTag|CloseTag|SelfClosingTag|JSXOpenTag|JSXCloseTag|JSXSelfClosingTag|Import.*|Type.*)$/;

/** The tag an abbreviation starts with, "" for a class or id by itself. */
const leadOf = (abbreviation: string) =>
  /^\(*([A-Za-z][\w-]*)?/.exec(abbreviation)![1] ?? "";

const isKnown = (lead: string, kind: Kind, snippets: Record<string, string>) =>
  TAGS.has(lead) ||
  Object.hasOwn(snippets, lead) ||
  /^[a-z][a-z\d]*-[a-z\d-]+$/.test(lead) ||
  (kind === "jsx" && /^[A-Z]/.test(lead)) ||
  /^lorem\d*$/.test(lead);

const markupAt = (
  { extract, resolveConfig, default: expand }: Emmet,
  state: EditorState,
  position: number,
  kind: Kind,
): Abbreviation | null => {
  const line = state.doc.lineAt(position);
  const found = extract(line.text, position - line.from);
  if (!found || found.abbreviation.length > MAX_LENGTH) return null;
  const { abbreviation, start, end } = found;
  const from = line.from + start;
  const before = line.text.slice(0, start);
  const after = line.text.slice(end);
  // "Hello world." ends a sentence, and "foo" in "foo|bar" isn't finished.
  if (/[.#:$@>+^]$/.test(abbreviation) || /^[\w$.([]/.test(after)) return null;

  const names = [...ancestors(state, from)];
  const inElement = /^(?:JSXText|JSXElement)$/.test(names[0]);
  // The nearest thing counts: an element in a string's `${}` is fine.
  const blocked = names.findIndex(
    (name) => NO_MARKUP.test(name) || (kind === "html" && name === "Script"),
  );
  const element = names.findIndex((name) => /^(?:JSX)?Element$/.test(name));
  if (blocked !== -1 && (element === -1 || blocked < element)) return null;

  const { snippets } = resolveConfig({
    type: "markup",
    syntax: kind === "jsx" ? "jsx" : "html",
  });
  const lead = leadOf(abbreviation);
  const isWord = /^\w+$/.test(abbreviation);
  const alone = before.trim() === "";
  if (lead ? !isKnown(lead, kind, snippets) : !startsMarkup(abbreviation)) {
    return null;
  }
  if (isWord && (/^[A-Z]/.test(lead) || !alone)) return null;
  // Only the start of a page asks for a whole page.
  if (
    /^!+$/.test(abbreviation) &&
    (kind === "jsx" || !alone || line.number > 1)
  )
    return null;

  if (kind === "jsx" && !inElement) {
    // In code `a.b` is a property, unless an element is due.
    const code = state.sliceDoc(Math.max(0, from - 200), from);
    const due = /(?:\breturn|=>)\s*\(\s*$/.test(code);
    if (!due && !/(?:\breturn|=>)[ \t]*$/.test(code)) return null;
    if (isWord && !due) return null;
    if (lead.length === 1 && !/[>*#[{+]/.test(abbreviation)) return null;
  } else if (!alone && !/[>}]\s*$/.test(before)) return null;

  const template = expand(abbreviation, {
    syntax: kind === "jsx" ? "jsx" : "html",
    maxRepeat: MAX_REPEAT,
    options: {
      ...output,
      "output.selfClosingStyle": kind === "jsx" ? "xhtml" : "html",
    },
  });
  return template ? { from, to: line.from + end, template } : null;
};

const startsMarkup = (abbreviation: string) =>
  /^\(*(?:[.#][A-Za-z_-]|\[\w)|^!+$/.test(abbreviation);

/* ─────────────────────────────── Styles ─────────────────────────────── */

let properties: ReadonlySet<string> | null = null;

/** Every property that Emmet's own list has an abbreviation for. */
const knownProperties = (snippets: Record<string, string>) => {
  properties ??= new Set(
    Object.values(snippets).flatMap(
      (value) => /^([a-z-]+)(?::|$)/.exec(value)?.[1] ?? [],
    ),
  );
  return properties;
};

/**
 * Whether the letters are the starts of the words they stand for, like "jcc"
 * for "justify-content: center". Emmet itself finds something for any word.
 */
const isShortFor = (letters: string, words: string) => {
  const parts = words.toLowerCase().split(/[^a-z]+/);
  const fits = (at: number, part: number): boolean => {
    if (at === letters.length) return true;
    for (let index = part; index < parts.length; index++) {
      const word = parts[index];
      for (let size = 1; letters.startsWith(word.slice(0, size), at); size++) {
        if (size > word.length) break;
        if (fits(at + size, index + 1)) return true;
      }
    }
    return false;
  };
  return fits(0, 0);
};

const isInRule = (text: string) => {
  const code = text.replace(/\/\*[\s\S]*?(?:\*\/|$)/g, "");
  return code.split("{").length > code.split("}").length;
};

const styleAt = (
  { resolveConfig, default: expand }: Emmet,
  state: EditorState,
  position: number,
  inAttribute: boolean,
): Abbreviation | null => {
  const line = state.doc.lineAt(position);
  const before = line.text.slice(0, position - line.from);
  const found = /(?:^|[\s{;}"'])(@?[a-z]+[\w.:%#!+-]*)$/i.exec(before);
  if (!found || found[1].length > MAX_LENGTH) return null;
  const [, abbreviation] = found;
  const from = position - abbreviation.length;
  const after = line.text.slice(position - line.from);
  if (!/^\s*(?:$|[;}"'])/.test(after)) return null;
  for (const name of ancestors(state, Math.max(from - 1, 0))) {
    if (/comment|^string/i.test(name) && !inAttribute) return null;
  }
  // A declaration starts here: nothing of it is on the line yet.
  const lead = before.slice(0, -abbreviation.length).trimEnd();
  if (lead && !/[{;}"']$/.test(lead) && !lead.endsWith("*/")) return null;
  if (!inAttribute && !abbreviation.startsWith("@")) {
    const above = state.sliceDoc(0, from);
    if (!isInRule(above)) return null;
    // The line above may be a selector or value that goes on here.
    if (!/(?:[{};]|\*\/|\/\/[^\n]*)\s*$/.test(above)) return null;
  }

  const { snippets } = resolveConfig({ type: "stylesheet", syntax: "css" });
  const letters = /^@?[a-z]+/i.exec(abbreviation)![0].toLowerCase();
  const template = expand(abbreviation, {
    type: "stylesheet",
    syntax: "css",
    options: output,
  });
  if (!abbreviation.startsWith("@")) {
    const [, property, value] = /^([a-z-]+): ([\s\S]*)$/.exec(template) ?? [];
    if (!property || !knownProperties(snippets).has(property)) return null;
    if (!Object.hasOwn(snippets, letters)) {
      // "li" is more likely a nested rule than the start of "list-style".
      if (TAGS.has(letters)) return null;
      if (!isShortFor(letters, `${property} ${value}`)) return null;
    } else if (/^h[1-6]$/.test(abbreviation)) return null;
  } else if (!Object.hasOwn(snippets, letters)) return null;
  const semicolon = template.endsWith(";") && after.startsWith(";") ? 1 : 0;
  return { from, to: position + semicolon, template };
};

/* ─────────────────────────────── Tab key ─────────────────────────────── */

/** What the abbreviation that ends at `position` stands for, if one does. */
export const abbreviationAt = (
  module: Emmet,
  state: EditorState,
  position: number,
  kind: Kind,
): Abbreviation | null => {
  try {
    if (kind === "css") return styleAt(module, state, position, false);
    if (kind === "html") {
      for (const name of ancestors(state, Math.max(position - 1, 0))) {
        if (name === "Styles") return styleAt(module, state, position, true);
        if (name === "StyleSheet") {
          return styleAt(module, state, position, false);
        }
      }
    }
    return markupAt(module, state, position, kind);
  } catch {
    // Not an abbreviation after all: `a[b` and the like don't parse.
    return null;
  }
};

/** The text alone, for several cursors: they can't each tab through fields. */
const plainText = (state: EditorState, { from, template }: Abbreviation) => {
  let cursor = -1;
  const indent = /^\s*/.exec(state.doc.lineAt(from).text)![0];
  const text = template
    .replace(/\t/g, state.facet(indentUnit))
    .replace(/\n/g, `\n${indent}`)
    .split(/(\$\{\d+(?::(?:\\[{}]|[^{}])*)?\})/)
    .reduce((result, part, index) => {
      if (index % 2 === 0) return result + part.replace(/\\([{}])/g, "$1");
      if (cursor === -1) cursor = result.length;
      const placeholder = /^\$\{\d+:?([\s\S]*)\}$/.exec(part)![1];
      return result + placeholder.replace(/\\([{}])/g, "$1");
    }, "");
  return { text, cursor: cursor === -1 ? text.length : cursor };
};

/** Expands the abbreviation at every cursor; false when one hasn't any. */
export const expandAbbreviation = (
  module: Emmet,
  kind: Kind,
  {
    state,
    dispatch,
  }: { state: EditorState; dispatch: (tr: Transaction) => void },
) => {
  const { ranges, mainIndex } = state.selection;
  if (state.readOnly || ranges.some(({ empty }) => !empty)) return false;
  const found: Abbreviation[] = [];
  for (const { head } of ranges) {
    const abbreviation = abbreviationAt(module, state, head, kind);
    if (!abbreviation) return false;
    found.push(abbreviation);
  }
  /** One step to undo: back to the abbreviation as it was typed. */
  const annotations = isolateHistory.of("full");
  if (found.length === 1) {
    const [{ from, to, template }] = found;
    snippet(template)(
      {
        state,
        dispatch: ({ changes, selection, effects }: Transaction) =>
          dispatch(
            state.update({
              changes,
              selection: selection ?? { anchor: changes.mapPos(to, 1) },
              effects,
              annotations,
              scrollIntoView: true,
              userEvent: "input.complete",
            }),
          ),
      },
      null,
      from,
      to,
    );
    return true;
  }
  const edits = found.map((abbreviation) => ({
    ...abbreviation,
    ...plainText(state, abbreviation),
  }));
  let shift = 0;
  const cursors = edits.map(({ from, to, text, cursor }) => {
    const place = from + shift + cursor;
    shift += text.length - (to - from);
    return EditorSelection.cursor(place);
  });
  dispatch(
    state.update({
      changes: edits.map(({ from, to, text }) => ({ from, to, insert: text })),
      selection: EditorSelection.create(cursors, mainIndex),
      annotations,
      scrollIntoView: true,
      userEvent: "input.complete",
    }),
  );
  return true;
};

/**
 * Tab turns `ul>li*3` or `m10` into the code it is short for. Anything that
 * isn't clearly an abbreviation leaves the key to suggestions and indenting.
 */
export const emmetAbbreviations = (fileName: string): Extension => {
  const kind = emmetKind(fileName);
  if (!kind) return [];
  return [
    ViewPlugin.define(() => {
      void loadEmmet().catch(() => undefined);
      return {};
    }),
    keymap.of([
      {
        key: "Tab",
        run: (view) =>
          emmet !== null &&
          // Text is typed in Vim's insert mode only.
          !view.scrollDOM.classList.contains("cm-vimMode") &&
          expandAbbreviation(emmet, kind, view),
      },
    ]),
  ];
};
