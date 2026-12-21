/**
 * Settings search: every word of the query must match a word of the text,
 * as a prefix, a substring, or with a small typo ("minmap" finds "Minimap").
 */

const tokenize = (text: string) =>
  text
    .toLowerCase()
    .split(/[^a-z0-9⌘]+/)
    .filter(Boolean);

/** Typos allowed for a query word of this length. */
const allowedTypos = (length: number) => {
  if (length >= 8) return 2;
  if (length >= 4) return 1;
  return 0;
};

/** Optimal string alignment distance: edits, counting a swap of neighbours as one. */
export const editDistance = (a: string, b: string) => {
  const rows = a.length + 1;
  const cols = b.length + 1;
  const d: number[][] = Array.from({ length: rows }, (_, i) => {
    const row = new Array<number>(cols).fill(0);
    row[0] = i;
    if (i === 0) for (let j = 0; j < cols; j++) row[j] = j;
    return row;
  });
  for (let i = 1; i < rows; i++) {
    for (let j = 1; j < cols; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(
        d[i - 1][j] + 1,
        d[i][j - 1] + 1,
        d[i - 1][j - 1] + cost,
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[a.length][b.length];
};

const wordMatches = (word: string, tokens: string[]) => {
  const typos = allowedTypos(word.length);
  return tokens.some((token) => {
    if (token.startsWith(word)) return true;
    if (word.length >= 3 && token.includes(word)) return true;
    // Fuzzy only when the first letter agrees, to keep noise down.
    if (typos === 0 || token[0] !== word[0]) return false;
    return [
      token,
      token.slice(0, word.length),
      token.slice(0, word.length + 1),
    ].some((candidate) => editDistance(word, candidate) <= typos);
  });
};

/** True when `text` matches every word of `query`. An empty query matches nothing. */
export const matchesSettingsQuery = (text: string, query: string) => {
  const words = tokenize(query);
  if (words.length === 0) return false;
  const tokens = tokenize(text);
  return words.every((word) => wordMatches(word, tokens));
};
