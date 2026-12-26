export interface FuzzyMatch {
  score: number;
  /** Indices in the target that matched, for highlighting. */
  indices: number[];
}

/** Added to a match that lies wholly in the focused part (the file name). */
const FOCUS_BONUS = 20;

/** Scoring weights of `matchFrom`. */
const SCORE = {
  perChar: 1,
  consecutive: 6,
  wordStart: 4,
  /** Per skipped character between matches, up to `maxGap`. */
  gapPenalty: 0.5,
  maxGap: 4,
  prefix: 8,
  /** Per character of the target: shorter is tighter. */
  lengthPenalty: 0.02,
} as const;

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
  if (focused) return { ...focused, score: focused.score + FOCUS_BONUS };
  return focusFrom > 0 ? matchFrom(needle, haystack, target, 0) : null;
};

/**
 * `text` in as few pieces as can be, by whether a letter matched. `indices`
 * count from `offset` before the text.
 */
export const highlightRuns = (
  text: string,
  indices: ReadonlySet<number>,
  offset = 0,
) => {
  const runs: { text: string; isMatch: boolean }[] = [];
  let index = offset;
  // By whole characters, though an emoji counts for two in `indices`.
  for (const char of text) {
    const isMatch = indices.has(index);
    const last = runs.at(-1);
    if (last?.isMatch === isMatch) last.text += char;
    else runs.push({ text: char, isMatch });
    index += char.length;
  }
  return runs;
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
    score += SCORE.perChar;
    if (previous !== undefined && index === previous + 1) {
      score += SCORE.consecutive;
    }
    if (isWordStart(target, index)) score += SCORE.wordStart;
    if (previous !== undefined) {
      score -= Math.min(index - previous - 1, SCORE.maxGap) * SCORE.gapPenalty;
    }
    indices.push(index);
    position = index + 1;
  }

  if (haystack.startsWith(needle, start)) score += SCORE.prefix;
  // Shorter targets are tighter matches.
  score -= target.length * SCORE.lengthPenalty;
  return { score, indices };
};
