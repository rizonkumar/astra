import { syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import type { SyntaxNode } from "@lezer/common";

import { COLOR_NAMES } from "./color-names";
import type { StyleRange } from "./protocol";

/** A colour written out in a file, or a variable that may hold one. */
export interface WrittenColor extends StyleRange {
  /** The colour as CSS has it. */
  css: string;
  /** In a Tailwind class, where "_" stands for a space. */
  inClass?: boolean;
}

/** How far around the visible lines to look for where a value begins. */
const MARGIN = 2_000;
const MAX_FOUND = 500;

const STYLESHEET = /\.(?:css|scss|less)$/i;
const MARKUP = /\.(?:html?|svg|[cm]?[jt]s|[jt]sx)$/i;

/** Files that can have colours in them. */
export const hasColors = (path: string) =>
  STYLESHEET.test(path) || MARKUP.test(path);

const blank = (text: string) => " ".repeat(text.length);

/* ───────────────────────────── One value ───────────────────────────── */

const FUNCTIONS =
  "rgba?|hsla?|hwb|lab|lch|oklab|oklch|color(?:-mix)?|light-dark|var";
const START = new RegExp(
  `(?<![\\w&#/$@.-])#(?:[\\da-f]{8}|[\\da-f]{6}|[\\da-f]{3,4})(?![\\w-])|` +
    `(?<![\\w$@.-])(?:${FUNCTIONS})\\(|` +
    `(?<![\\w$@.#(-])[a-z]{3,20}(?![\\w(.-])`,
  "gi",
);
/** After "_", which is a space in a class. */
const START_IN_CLASS = new RegExp(
  START.source.replaceAll("(?<![\\w", "(?<![a-zA-Z\\d"),
  "gi",
);

/** The end of the call whose "(" is before `from`; -1 without one. */
const closing = (text: string, from: number) => {
  let depth = 1;
  for (let at = from; at < text.length; at++) {
    if (text[at] === "(") depth++;
    else if (text[at] === ")" && --depth === 0) return at + 1;
  }
  return -1;
};

interface ValueOptions {
  /** Words such as "red" count too. */
  names?: boolean;
  inClass?: boolean;
}

const scanValue = (
  text: string,
  offset: number,
  { names = false, inClass = false }: ValueOptions,
  found: WrittenColor[],
) => {
  const start = inClass ? START_IN_CLASS : START;
  start.lastIndex = 0;
  for (let match; (match = start.exec(text));) {
    const { index } = match;
    let end = index + match[0].length;
    if (match[0].endsWith("(")) {
      // What these two mix has swatches of its own.
      if (/^(?:color-mix|light-dark)/i.test(match[0])) continue;
      end = closing(text, end);
      if (end === -1) continue;
      start.lastIndex = end;
    } else if (match[0][0] !== "#") {
      if (!names || !COLOR_NAMES.has(match[0].toLowerCase())) continue;
    }
    const css = text.slice(index, end);
    found.push({
      from: offset + index,
      to: offset + end,
      css: inClass ? css.replaceAll("_", " ") : css,
      ...(inClass && { inClass }),
    });
  }
};

/** `bg-[#fff]`, `shadow-[0_1px_2px_rgb(0_0_0/20%)]`, `[color:#fff]`. */
const scanClasses = (text: string, offset: number, found: WrittenColor[]) => {
  for (const { 0: group, index } of text.matchAll(/\[[^\s\][]+\]/g)) {
    scanValue(group, offset + index, { inClass: true }, found);
  }
};

/* ──────────────────────────── Stylesheets ──────────────────────────── */

/** Properties where a word like "red" is a colour, not a name of something. */
const NAMED =
  /color|background|border|outline|shadow|fill|stroke|image|filter|mask|decoration|emphasis|column-rule/i;

/** Without comments, strings, addresses and interpolations; same length. */
const plain = (text: string, lineComments: boolean) =>
  text
    .replace(
      lineComments
        ? /\/\*[\s\S]*?(?:\*\/|$)|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\burl\([^)\n]*\)|\/\/[^\n]*/g
        : /\/\*[\s\S]*?(?:\*\/|$)|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\burl\([^)\n]*\)/g,
      blank,
    )
    // Still a word there, so `#{$name}: red` stays a declaration.
    .replace(/[#$@]\{[^{}]*\}/g, (text) => "x".repeat(text.length));

const scanCss = (
  text: string,
  offset: number,
  lineComments: boolean,
  found: WrittenColor[],
) => {
  for (const segment of plain(text, lineComments).matchAll(/[^;{}]+/g)) {
    const [part] = segment;
    const end = segment.index + part.length;
    // What comes before a "{" is a selector or a condition.
    if (text[end] === "{") continue;
    const at = offset + segment.index;
    if (/^\s*@apply\b/.test(part)) {
      scanClasses(part, at, found);
      continue;
    }
    const declaration = /^\s*([\w$@-]+)\s*:\s*/.exec(part);
    if (!declaration) {
      if (/^\s*(?:@(?:include|return)\b|[.#][\w-]+\()/.test(part)) {
        scanValue(part, at, {}, found);
      }
      continue;
    }
    const [lead, property] = declaration;
    const value = part.slice(lead.length);
    const isVariable = /^(?:--|[$@])/.test(property);
    const names = isVariable
      ? /^[a-z]+\s*$/i.test(value)
      : NAMED.test(property);
    scanValue(value, at + lead.length, { names }, found);
  }
};

/* ───────────────────────── Strings, attributes ───────────────────────── */

/** `1px solid #ddd`, `linear-gradient(#000, #fff)`, `0 0 4px #000`. */
const CSS_VALUE =
  /\d(?:px|r?em|%)|\b(?:solid|dashed|dotted|inset)\b|gradient\(/i;
const WHOLE = new RegExp(
  `^\\s*(?:#[\\da-f]{3,8}|(?:${FUNCTIONS})\\([^]*\\))\\s*$`,
  "i",
);

/** A string in code: only what can't be anything but a colour. */
const scanString = (
  text: string,
  offset: number,
  options: ValueOptions,
  found: WrittenColor[],
) => {
  if (options.names || WHOLE.test(text) || CSS_VALUE.test(text)) {
    if (!text.includes("[")) return scanValue(text, offset, options, found);
  }
  if (text.includes("[")) scanClasses(text, offset, found);
  else if (/(?:rgb|hsl|oklch|oklab)a?\(/i.test(text)) {
    scanValue(text, offset, options, found);
  }
};

/** Attributes whose "#…" is a link or a name. */
const NOT_COLORS =
  /^(?:href|xlink:?href|id|for|html-?for|key|to|src|srcset|d|name|value|placeholder|title|alt|aria-.*)$/i;
/** SVG's, which take any CSS colour. */
const PAINT =
  /^(?:fill|stroke|color|bgcolor|stop-?color|flood-?color|lighting-?color)$/i;
/** `querySelector("#fab")` looks for an id. */
const FINDS_ID =
  /(?:querySelector(?:All)?|closest|matches|locator|getElementById|\$)\(\s*$/;

const attributeName = (node: SyntaxNode, state: EditorState) => {
  const name =
    node.parent?.getChild("AttributeName") ??
    node.parent?.getChild("JSXIdentifier");
  return name ? state.sliceDoc(name.from, name.to) : "";
};

/**
 * The colours written in `ranges`, the visible parts of the text. Nothing
 * outside of them is read, but for a little around each to know its context.
 */
export const scanColors = (
  state: EditorState,
  path: string,
  ranges: readonly StyleRange[],
): WrittenColor[] => {
  const found: WrittenColor[] = [];
  const { length } = state.doc;
  const tree = syntaxTree(state);

  /** Reads the part of a stretch of text around `range`. */
  const read = (
    { from, to }: StyleRange,
    range: StyleRange,
    scan: (text: string, offset: number) => void,
  ) => {
    const start = Math.max(from, range.from - MARGIN);
    const end = Math.min(to, range.to + MARGIN);
    if (start < end) scan(state.sliceDoc(start, end), start);
  };

  for (const range of ranges) {
    if (STYLESHEET.test(path)) {
      let from = 0;
      // Not from the middle of a comment, whose start would be missed.
      const start = Math.max(0, range.from - MARGIN);
      if (start > 0) {
        const node = tree.resolveInner(start, 1);
        if (/comment/i.test(node.name)) from = node.to;
      }
      read({ from, to: length }, range, (text, offset) =>
        scanCss(text, offset, !/\.css$/i.test(path), found),
      );
      continue;
    }
    tree.iterate({
      ...range,
      enter: ({ name, node }) => {
        switch (name) {
          case "StyleSheet":
            read(node, range, (text, offset) =>
              scanCss(text, offset, false, found),
            );
            return false;
          case "ImportDeclaration":
          case "ImportStatement":
            return false;
          case "AttributeValue":
          case "JSXAttributeValue": {
            const attribute = attributeName(node, state);
            if (NOT_COLORS.test(attribute)) return false;
            const inside = { from: node.from + 1, to: node.to - 1 };
            read(inside, range, (text, offset) => {
              if (attribute === "style") scanCss(text, offset, false, found);
              else {
                scanString(
                  text,
                  offset,
                  { names: PAINT.test(attribute) },
                  found,
                );
              }
            });
            return false;
          }
          case "String": {
            const before = state.sliceDoc(
              Math.max(0, node.from - 40),
              node.from,
            );
            if (FINDS_ID.test(before)) return false;
            read({ from: node.from + 1, to: node.to - 1 }, range, (text, at) =>
              scanString(text, at, {}, found),
            );
            return false;
          }
          case "TemplateString": {
            read(
              { from: node.from + 1, to: node.to - 1 },
              range,
              (text, at) => {
                if (/[\w-]\s*:\s*[^;]+;/.test(text)) {
                  scanCss(text, at, false, found);
                } else scanString(plain(text, false), at, {}, found);
              },
            );
            // Strings in its `${}` are read by themselves.
            return;
          }
        }
      },
    });
  }

  const seen = new Set<number>();
  return found
    .filter(({ from, to }) => {
      const isNew =
        !seen.has(from) &&
        ranges.some((range) => from < range.to && to > range.from);
      if (isNew) seen.add(from);
      return isNew;
    })
    .sort((a, b) => a.from - b.from)
    .slice(0, MAX_FOUND);
};
