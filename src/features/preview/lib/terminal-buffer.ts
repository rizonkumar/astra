/** Reads text out of a terminal's buffer, across the lines it wrapped. */

/** What is read of xterm's `IBuffer`. */
export interface TerminalBuffer {
  length: number;
  getLine: (row: number) => BufferLine | undefined;
}

interface BufferLine {
  isWrapped: boolean;
  length: number;
  getCell: (
    column: number,
  ) => { getChars: () => string; getWidth: () => number } | undefined;
  translateToString: (trimRight?: boolean) => string;
}

/** Rows above and below that a wrapped line is followed for. */
const MAX_WRAPPED_ROWS = 20;

/** The cell a character is in; the row and column count from 0. */
export interface Cell {
  row: number;
  column: number;
  width: number;
}

/** The whole line that `row` is part of, with the cell of every character. */
export const readWrappedLine = (
  buffer: TerminalBuffer,
  row: number,
  columns: number,
) => {
  let first = row;
  while (
    row - first < MAX_WRAPPED_ROWS &&
    first > 0 &&
    buffer.getLine(first)?.isWrapped
  ) {
    first--;
  }
  let last = row;
  while (last - row < MAX_WRAPPED_ROWS && buffer.getLine(last + 1)?.isWrapped) {
    last++;
  }
  let text = "";
  const cells: Cell[] = [];
  for (let at = first; at <= last; at++) {
    const line = buffer.getLine(at);
    if (!line) break;
    for (let column = 0; column < Math.min(line.length, columns); column++) {
      const cell = line.getCell(column);
      const width = cell?.getWidth() ?? 1;
      // The second half of a wide character.
      if (width === 0) continue;
      const chars = cell?.getChars() || " ";
      text += chars;
      for (let i = 0; i < chars.length; i++) {
        cells.push({ row: at, column, width });
      }
    }
  }
  return { text, cells };
};

/** Everything in the terminal as text, with wrapped lines in one piece. */
export const readAll = (buffer: TerminalBuffer) => {
  const lines: string[] = [];
  for (let row = 0; row < buffer.length; row++) {
    const line = buffer.getLine(row);
    if (!line) continue;
    // Spaces at the end of a row belong to the text when it goes on below.
    const text = line.translateToString(!buffer.getLine(row + 1)?.isWrapped);
    if (line.isWrapped && lines.length > 0) lines[lines.length - 1] += text;
    else lines.push(text);
  }
  return lines.join("\n").trimEnd();
};
