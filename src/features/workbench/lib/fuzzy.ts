export interface FuzzyMatch {
  score: number;
  /** Indices in the target that matched, for highlighting. */
  indices: number[];
}

const SEPARATORS = new Set(["/", "\\", "-", "_", ".", " "]);

const isWordStart = (target: string, index: number) => {
  if (index === 0) return true;
  const previous = target[index - 1];
  const current = target[index];
  return (
    SEPARATORS.has(previous) ||
    (previous === previous.toLowerCase() && current !== current.toLowerCase())
  );
};

/**
 * Subsequence match of `query` in `target` (case-insensitive), scored so that
 * consecutive runs, word starts and matches in `target[focusFrom..]` (the
 * file name) rank first. Returns null when not every query character matches.
 */
export const fuzzyMatch = (
  query: string,
  target: string,
  focusFrom = 0,
): FuzzyMatch | null => {
  const needle = query.replace(/\s+/g, "").toLowerCase();
  if (!needle) return { score: 0, indices: [] };
  const haystack = target.toLowerCase();

  // Prefer a match that lives entirely in the focused part (the file name).
  const focused = matchFrom(needle, haystack, target, focusFrom);
  const anywhere =
    focusFrom > 0 ? matchFrom(needle, haystack, target, 0) : null;
  if (focused) return { ...focused, score: focused.score + 20 };
  return anywhere;
};

const matchFrom = (
  needle: string,
  haystack: string,
  target: string,
  start: number,
): FuzzyMatch | null => {
  const indices: number[] = [];
  let score = 0;
  let position = start;

  for (const char of needle) {
    const index = haystack.indexOf(char, position);
    if (index === -1) return null;
    const previous = indices[indices.length - 1];
    score += 1;
    if (previous !== undefined && index === previous + 1) score += 6;
    if (isWordStart(target, index)) score += 4;
    if (previous !== undefined)
      score -= Math.min(index - previous - 1, 4) * 0.5;
    indices.push(index);
    position = index + 1;
  }

  if (haystack.startsWith(needle, start)) score += 8;
  // Shorter targets are tighter matches.
  score -= target.length * 0.02;
  return { score, indices };
};
