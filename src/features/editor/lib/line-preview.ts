/** Columns of a line shown before the match when the line is long. */
const LEAD = 40;

/**
 * A line for a list, starting where its code starts, cut around the part it
 * is listed for. A long line is cut from the left so that part stays in view.
 */
export const linePreview = ({
  lineText,
  column,
  length,
}: {
  lineText: string;
  /** 0-based. */
  column: number;
  length: number;
}) => {
  const indent = lineText.length - lineText.trimStart().length;
  const start = Math.max(Math.min(indent, column), column - LEAD);
  return {
    before: `${start > indent ? "…" : ""}${lineText.slice(start, column)}`,
    match: lineText.slice(column, column + length),
    after: lineText.slice(column + length),
  };
};
