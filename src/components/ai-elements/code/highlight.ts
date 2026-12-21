/**
 * Syntax highlighting for chat code blocks with the editor's own Lezer
 * parsers and highlight style, so a block is coloured exactly as the file
 * would be in the editor, in every theme. Parsers load per language on first
 * use (the same chunks the editor loads) and are cached.
 */
import { Language, LanguageSupport } from "@codemirror/language";
import { highlightTree } from "@lezer/highlight";

import { highlightStyle } from "@/features/editor/extensions/highlight-style";
import {
  getLanguage,
  getLoadedLanguage,
  loadLanguage,
} from "@/features/editor/extensions/languages";

import type { CodeLanguage } from "./fence";

/** A run of text and the highlight style's class for it (null: plain). */
export type Token = readonly [text: string, className: string | null];
export type HighlightedLine = Token[];

const toLanguage = (extension: unknown): Language | null => {
  if (extension instanceof LanguageSupport) return extension.language;
  if (extension instanceof Language) return extension;
  return null;
};

/** The parser for `language` if it is loaded already (no await needed). */
export const getLoadedParser = (language: CodeLanguage) =>
  language.fileName
    ? toLanguage(getLoadedLanguage(getLanguage(language.fileName)))
    : null;

/** Loads the parser for `language`; null for plain text or a failed load. */
export const loadParser = async (language: CodeLanguage) =>
  language.fileName
    ? toLanguage(await loadLanguage(getLanguage(language.fileName)))
    : null;

let styleMounted = false;

/**
 * The highlight style's CSS (class → `var(--syn-*)`) on the page. Editors
 * mount it too; chat may show code before any editor exists.
 */
export const mountHighlightStyle = () => {
  if (styleMounted || typeof document === "undefined") return;
  const rules = highlightStyle.module?.getRules();
  if (!rules) return;
  styleMounted = true;
  const style = document.createElement("style");
  style.dataset.flintCodeHighlight = "";
  style.textContent = rules;
  document.head.append(style);
};

/** Splits plain text into lines of one token each. */
export const plainLines = (code: string): HighlightedLine[] =>
  code.split("\n").map((line) => [[line, null]]);

/** Highlights `code` with `parser`, split into lines. */
export const highlightLines = (
  code: string,
  parser: Language,
): HighlightedLine[] => {
  const tree = parser.parser.parse(code);
  const lines: HighlightedLine[] = [[]];
  const push = (text: string, className: string | null) => {
    const parts = text.split("\n");
    parts.forEach((part, index) => {
      if (index > 0) lines.push([]);
      if (part) lines[lines.length - 1].push([part, className]);
    });
  };
  let at = 0;
  highlightTree(tree, highlightStyle, (from, to, classes) => {
    if (from > at) push(code.slice(at, from), null);
    push(code.slice(from, to), classes);
    at = to;
  });
  if (at < code.length) push(code.slice(at), null);
  return lines;
};

/** Recent results, so re-renders and remounts don't parse again. */
const cache = new Map<string, HighlightedLine[]>();
const CACHE_SIZE = 120;

export const cachedHighlight = (
  code: string,
  language: CodeLanguage,
  parser: Language,
) => {
  const key = `${language.id}\u0000${code}`;
  const hit = cache.get(key);
  if (hit) {
    // Refresh recency, so eviction drops the least recently used entry.
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  const lines = highlightLines(code, parser);
  cache.set(key, lines);
  if (cache.size > CACHE_SIZE) {
    cache.delete(cache.keys().next().value as string);
  }
  return lines;
};

/** A cached result for exactly this code, without parsing. */
export const peekHighlight = (code: string, language: CodeLanguage) =>
  cache.get(`${language.id}\u0000${code}`) ?? null;
