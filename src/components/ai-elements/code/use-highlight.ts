"use client";

import type { Language } from "@codemirror/language";
import { useEffect, useMemo, useRef, useState } from "react";

import type { CodeLanguage } from "./fence";
import {
  cachedHighlight,
  getLoadedParser,
  loadParser,
  mountHighlightStyle,
  peekHighlight,
  plainLines,
  type HighlightedLine,
} from "./highlight";

/** Shortest gap between two highlights of a block that is still streaming. */
const THROTTLE_MS = 120;

interface Result {
  code: string;
  /** The language id it was parsed as. */
  id: string;
  lines: HighlightedLine[];
}

/**
 * The block's lines, coloured once its parser has loaded. The plain text
 * shows at once in the same layout, so colour arrives with no shift. While
 * code streams in, a block is parsed again at most every `THROTTLE_MS`; in
 * between, lines already coloured keep their colour and only the new tail
 * shows plain.
 */
export const useHighlight = (
  code: string,
  language: CodeLanguage | null,
): HighlightedLine[] => {
  const [parser, setParser] = useState<{
    id: string;
    parser: Language | null;
  } | null>(() =>
    language ? { id: language.id, parser: getLoadedParser(language) } : null,
  );
  const [result, setResult] = useState<Result | null>(() =>
    language ? cachedResult(code, language) : null,
  );
  const lastRun = useRef(0);

  useEffect(() => {
    mountHighlightStyle();
  }, []);

  // Load the language's parser (once per language, shared by every block).
  useEffect(() => {
    if (!language?.fileName) return;
    if (parser?.id === language.id && parser.parser) return;
    let cancelled = false;
    loadParser(language)
      .then((loaded) => {
        if (!cancelled) setParser({ id: language.id, parser: loaded });
      })
      .catch(() => {
        // A failed chunk load leaves the block plain; no state change, so no retry loop.
      });
    return () => {
      cancelled = true;
    };
  }, [language, parser]);

  const ready =
    language && parser?.id === language.id && parser.parser
      ? parser.parser
      : null;

  useEffect(() => {
    if (!ready || !language) return;
    if (result?.code === code && result.id === language.id) return;
    const run = () => {
      lastRun.current = performance.now();
      setResult({
        code,
        id: language.id,
        lines: cachedHighlight(code, language, ready),
      });
    };
    const wait = THROTTLE_MS - (performance.now() - lastRun.current);
    if (wait <= 0) {
      // Parse off the render path, but within the same frame budget.
      const frame = requestAnimationFrame(run);
      return () => cancelAnimationFrame(frame);
    }
    const timer = window.setTimeout(run, wait);
    return () => window.clearTimeout(timer);
  }, [code, language, ready, result]);

  return useMemo(() => {
    if (language && result?.id === language.id && result.code === code) {
      return result.lines;
    }
    const plain = plainLines(code);
    if (!language || !result || result.id !== language.id) return plain;
    // Streaming: reuse the coloured lines the new text still starts with.
    // The last coloured line may be cut mid-token, so it shows plain.
    if (!code.startsWith(result.code)) return plain;
    const keep = Math.max(0, result.lines.length - 1);
    return [...result.lines.slice(0, keep), ...plain.slice(keep)];
  }, [code, language, result]);
};

/**
 * A result to start with: cached, or parsed now when the parser is already
 * loaded, so a remounted or finished block never flashes plain.
 */
const cachedResult = (code: string, language: CodeLanguage): Result | null => {
  const cached = peekHighlight(code, language);
  if (cached) return { code, id: language.id, lines: cached };
  const parser = getLoadedParser(language);
  return parser
    ? { code, id: language.id, lines: cachedHighlight(code, language, parser) }
    : null;
};
