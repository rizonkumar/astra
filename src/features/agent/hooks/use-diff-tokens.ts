"use client";

import type { Language } from "@codemirror/language";
import { useEffect, useMemo, useState } from "react";

import {
  highlightLines,
  loadParser,
  mountHighlightStyle,
  type HighlightedLine,
} from "@/components/ai-elements/code/highlight";
import { splitLines } from "@/lib/diff";

/** Past this size a side of a diff stays plain, so parsing can't stall it. */
const MAX_HIGHLIGHT_CHARS = 300_000;

const highlight = (text: string | undefined, parser: Language | null) =>
  parser && text && text.length <= MAX_HIGHLIGHT_CHARS
    ? highlightLines(splitLines(text).join("\n"), parser)
    : null;

/**
 * Both sides of a diff coloured with the editor's parsers and theme, one
 * entry per line. Null while the grammar loads and for plain text.
 */
export const useDiffTokens = (
  path: string | undefined,
  before: string | undefined,
  after: string | undefined,
): { before: HighlightedLine[] | null; after: HighlightedLine[] | null } => {
  const [loaded, setLoaded] = useState<{
    path: string;
    parser: Language | null;
  } | null>(null);

  useEffect(() => {
    mountHighlightStyle();
    if (!path) return;
    let cancelled = false;
    const fileName = path.slice(path.lastIndexOf("/") + 1);
    loadParser({ id: fileName, label: fileName, fileName })
      .then((parser) => {
        if (!cancelled) setLoaded({ path, parser });
      })
      // A grammar that fails to load leaves the diff plain.
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [path]);

  const parser = loaded && loaded.path === path ? loaded.parser : null;
  return {
    before: useMemo(() => highlight(before, parser), [before, parser]),
    after: useMemo(() => highlight(after, parser), [after, parser]),
  };
};
