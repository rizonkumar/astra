import { fuzzyMatch } from "@/features/workbench/lib/fuzzy";

import type { CodeSymbol } from "./protocol";

export interface RankedSymbol {
  symbol: CodeSymbol;
  /** Positions in the name that matched. */
  indices: number[];
}

const range = (from: number, length: number) =>
  Array.from({ length }, (_, index) => from + index);

const isWordStart = (name: string, index: number) =>
  index === 0 ||
  /[^\p{L}\d]/u.test(name[index - 1]) ||
  (/\p{Lu}/u.test(name[index]) && !/\p{Lu}/u.test(name[index - 1]));

/**
 * How well a name matches, lower being better: the name itself, its start, the
 * start of a word in it, any part of it, then its letters in order ("qoc" for
 * QuickOpenContent).
 */
const matchName = (query: string, name: string) => {
  if (name === query) return { rank: 0, indices: range(0, name.length) };
  const wanted = query.toLowerCase();
  const lower = name.toLowerCase();
  if (lower === wanted) return { rank: 1, indices: range(0, name.length) };
  let part = lower.indexOf(wanted);
  if (part === 0) return { rank: 2, indices: range(0, wanted.length) };
  const anywhere = part;
  while (part !== -1 && !isWordStart(name, part)) {
    part = lower.indexOf(wanted, part + 1);
  }
  if (part !== -1) return { rank: 3, indices: range(part, wanted.length) };
  if (anywhere !== -1) {
    return { rank: 4, indices: range(anywhere, wanted.length) };
  }
  const loose = fuzzyMatch(wanted, name);
  if (!loose || !isWordStart(name, loose.indices[0])) return null;
  // Under one rank: the tighter of two loose matches comes first.
  return { rank: 6 - Math.tanh(loose.score / 40), indices: loose.indices };
};

/** Between equal names, what people look for most often. */
const KIND_ORDER: Record<CodeSymbol["kind"], number> = {
  component: 0,
  function: 0,
  class: 0,
  type: 1,
  enum: 1,
  variable: 2,
  method: 2,
};

/** The symbols whose name matches, best first, and how many there are. */
export const rankSymbols = (
  symbols: readonly CodeSymbol[],
  search: string,
  max: number,
) => {
  const query = search.replace(/\s+/g, "");
  if (!query) return { found: [], total: 0 };
  const matches = symbols.flatMap((symbol) => {
    const match = matchName(query, symbol.name);
    return match ? [{ symbol, ...match }] : [];
  });
  matches.sort(
    (a, b) =>
      a.rank - b.rank ||
      Number(a.symbol.container !== null) -
        Number(b.symbol.container !== null) ||
      KIND_ORDER[a.symbol.kind] - KIND_ORDER[b.symbol.kind] ||
      a.symbol.name.length - b.symbol.name.length ||
      a.symbol.path.localeCompare(b.symbol.path) ||
      a.symbol.line - b.symbol.line,
  );
  const found: RankedSymbol[] = matches
    .slice(0, max)
    .map(({ symbol, indices }) => ({ symbol, indices }));
  return { found, total: matches.length };
};
