const LINE_PATTERN = /^\s*(\d+)\s*(?:[:,]\s*(\d+)\s*)?$/;

export interface LineTarget {
  line: number;
  /** 0-based. */
  column: number;
}

/** "12", "12:4" or "12,4" as a line (1-based) and column, if the line exists. */
export const parseTarget = (
  value: string,
  lineCount: number,
): LineTarget | null => {
  const match = LINE_PATTERN.exec(value);
  if (!match) return null;
  const line = Number(match[1]);
  if (line < 1 || line > lineCount) return null;
  return { line, column: match[2] ? Math.max(0, Number(match[2]) - 1) : 0 };
};

/** The line under the input: what Enter will do, or why it can't. */
export const goToLineHint = (
  lineCount: number,
  isInvalid: boolean,
  target: LineTarget | null,
  cursorLine: number,
) => {
  if (lineCount === 0) return "Open a text file to go to a line.";
  if (isInvalid) return `Enter a line between 1 and ${lineCount}.`;
  if (!target) return `Current line ${cursorLine} of ${lineCount}.`;
  const column = target.column ? `, column ${target.column + 1}` : "";
  return `Go to line ${target.line}${column}.`;
};
