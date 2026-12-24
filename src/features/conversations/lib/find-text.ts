/**
 * Finding text in what a thread shows. The page is read as pieces of text in
 * reading order, so a match can run through bold words, links and coloured
 * code, but never from one paragraph, list item or code line into the next.
 */

/** The text of one text node, or null where a block starts or ends. */
export type Piece = string | null;

/** A place in the pieces: which one, and how far into it. */
export type Place = [piece: number, offset: number];

/** Stands for a block's edge; no query can hold it. */
const EDGE = "\u0000";

/** What is looked for, or null when there is nothing to look for. */
export const findPattern = (query: string) => {
  const words = query.replaceAll(EDGE, "").trim();
  if (!words) return null;
  const source = words
    .replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&")
    .replace(/\s+/g, "\\s+");
  // The flags compare letters without case and keep every position, which
  // comparing lower-cased text would not ("İ" grows).
  return new RegExp(source, "giu");
};

/** Every match in order, without overlaps. */
export const findInPieces = (
  pieces: readonly Piece[],
  query: string,
): { start: Place; end: Place }[] => {
  const pattern = findPattern(query);
  if (!pattern) return [];
  const starts: number[] = [];
  let text = "";
  for (const piece of pieces) {
    starts.push(text.length);
    text += piece ?? EDGE;
  }

  const found: { start: Place; end: Place }[] = [];
  let from = 0;
  /** The piece that holds the character at `index`; indexes only grow. */
  const pieceAt = (index: number) => {
    while (from + 1 < starts.length && starts[from + 1] <= index) from += 1;
    return from;
  };
  for (const match of text.matchAll(pattern)) {
    const first = pieceAt(match.index);
    const start: Place = [first, match.index - starts[first]];
    // By its last character, so an end never lands in the next piece.
    const end = match.index + match[0].length - 1;
    const last = pieceAt(end);
    found.push({ start, end: [last, end - starts[last] + 1] });
  }
  return found;
};

/** The next match in a direction, going round at the ends; -1 with none. */
export const stepMatch = (current: number, count: number, step: 1 | -1) => {
  if (count === 0) return -1;
  if (current < 0) return step === 1 ? 0 : count - 1;
  return (current + step + count) % count;
};

export interface FindState {
  query: string;
  count: number;
  /** The match that is shown, or -1. */
  current: number;
  /** The count is for this query and everything loaded so far. */
  counted: boolean;
  /** Every message of the thread is loaded. */
  complete: boolean;
}

/**
 * What the find bar says. It never says that nothing matches while part of
 * the thread is still out of view.
 */
export const describeFind = ({
  query,
  count,
  current,
  counted,
  complete,
}: FindState): { count: string; note: string | null } => {
  if (!query.trim()) return { count: "", note: null };
  if (!counted) return { count: "", note: complete ? null : LOADING_EARLIER };
  if (count > 0) {
    return {
      count: `${current + 1} of ${count}${complete ? "" : "+"}`,
      note: complete ? null : LOADING_EARLIER,
    };
  }
  return complete
    ? { count: "No matches", note: "Work logs aren't searched." }
    : { count: "", note: `Nothing so far. ${LOADING_EARLIER}` };
};

const LOADING_EARLIER = "Loading earlier messages…";
