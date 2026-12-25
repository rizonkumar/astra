import { cutText } from "../../../../convex/lib/text";

/** Search by meaning and by words as one ranked list, for the agent. */
export interface MeaningMatch {
  path: string;
  startLine: number;
  endLine: number;
  text: string;
}

export interface WordMatch {
  path: string;
  matches: { line: number; text: string }[];
}

const MAX_SNIPPETS = 10;
const MAX_SNIPPET_LINES = 14;
const MAX_LINE_CHARS = 200;
/** The usual constant of reciprocal rank fusion: it keeps first place from winning alone. */
const RANK_OFFSET = 60;

const rankScore = (rank: number) => 1 / (RANK_OFFSET + rank);

/** The first lines of a piece of code, at most `max`, with long ones cut. */
export const firstLines = (text: string, max: number) => {
  const lines = text.split("\n");
  return {
    lines: lines
      .slice(0, max)
      .map((line) =>
        line.length > MAX_LINE_CHARS
          ? `${cutText(line, 0, MAX_LINE_CHARS)}…`
          : line,
      ),
    more: Math.max(0, lines.length - max),
  };
};

const describePiece = ({ path, startLine, endLine, text }: MeaningMatch) => {
  const { lines, more } = firstLines(text, MAX_SNIPPET_LINES);
  return [
    `=== ${path}:${startLine}-${endLine} ===`,
    ...lines.map((line, index) => `${startLine + index}: ${line}`),
    ...(more > 0 ? [`… ${more} more ${more === 1 ? "line" : "lines"}`] : []),
  ].join("\n");
};

const describeWords = ({ path, matches }: WordMatch) =>
  [
    `=== ${path} ===`,
    ...matches.map(({ line, text }) => `${line}: ${text}`),
  ].join("\n");

/**
 * Merges the two lists by rank, since their scores can't be compared: code
 * that both found comes first.
 */
export const combineMatches = (meaning: MeaningMatch[], words: WordMatch[]) => {
  const withLines = words.filter(({ matches }) => matches.length > 0);
  const wordScore = new Map(
    withLines.map(({ path }, rank) => [path, rankScore(rank)]),
  );
  const found = new Set(meaning.map(({ path }) => path));
  const entries = [
    ...meaning.map((match, rank) => ({
      path: match.path,
      score: rankScore(rank) + (wordScore.get(match.path) ?? 0),
      text: describePiece(match),
    })),
    ...withLines
      .filter(({ path }) => !found.has(path))
      .map((match) => ({
        path: match.path,
        score: wordScore.get(match.path) ?? 0,
        text: describeWords(match),
      })),
  ];
  return entries.sort((a, b) => b.score - a.score).slice(0, MAX_SNIPPETS);
};
