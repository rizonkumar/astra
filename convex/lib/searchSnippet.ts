/** The part of a message a search result shows, with what matched in it. */

import { cutText } from "./text";

const BEFORE = 32;
const LENGTH = 140;
/** Convex search reads at most this many words of a query. */
const MAX_TERMS = 16;

/** The words of a query, as the search index splits them. */
export const searchTerms = (query: string) =>
  query
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .slice(0, MAX_TERMS);

export interface Snippet {
  text: string;
  /** Matched ranges inside `text`, as [start, end), in order. */
  ranges: [number, number][];
}

/** Markdown as it reads: without the marks for code, headings and bold. */
const plainText = (markdown: string) =>
  markdown
    .replace(/^\s*(?:```|~~~).*$/gm, " ")
    .replace(/^\s{0,3}(?:#{1,6}|>|[-*+])\s+/gm, "")
    .replace(/^\s*\|?(?:\s*:?-{3,}:?\s*\|)+.*$/gm, " ")
    .replace(/\*\*|`/g, "")
    .replace(/\s+/g, " ")
    .trim();

export const searchSnippet = (content: string, query: string): Snippet => {
  const flat = plainText(content);
  const lower = flat.toLowerCase();
  const terms = searchTerms(query);
  const first = terms
    .map((term) => lower.indexOf(term))
    .filter((index) => index >= 0)
    .sort((a, b) => a - b)[0];
  const start = Math.max(0, (first ?? 0) - BEFORE);
  const lead = start > 0 ? "…" : "";
  const body = cutText(flat, start, start + LENGTH);
  const text = `${lead}${body}${start + LENGTH < flat.length ? "…" : ""}`;

  const found: [number, number][] = [];
  const haystack = body.toLowerCase();
  for (const term of terms) {
    for (
      let index = haystack.indexOf(term);
      index >= 0;
      index = haystack.indexOf(term, index + term.length)
    ) {
      found.push([index + lead.length, index + lead.length + term.length]);
    }
  }
  const ranges: [number, number][] = [];
  for (const [from, to] of found.sort((a, b) => a[0] - b[0])) {
    const last = ranges.at(-1);
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else ranges.push([from, to]);
  }
  return { text, ranges };
};
