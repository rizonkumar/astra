export const MAX_ROWS = 20_000;
export const MAX_COLUMNS = 100;
const MAX_CELL_CHARS = 300;

export interface ParsedTable {
  /** The first line's cells. */
  header: string[];
  rows: string[][];
  /** More rows or columns than are shown. */
  moreRows: boolean;
  moreColumns: boolean;
  /** 1-based line of a quote that is never closed. */
  openQuote: number | null;
}

const DELIMITERS = [",", ";", "\t", "|"];
const SAMPLE_CHARS = 20_000;

/** The character that splits the first lines most evenly; else a comma. */
export const findDelimiter = (text: string, name: string) => {
  if (/\.tsv$/i.test(name)) return "\t";
  let best = { delimiter: ",", score: 0 };
  const sample = text.slice(0, SAMPLE_CHARS).replace(/"[^"]*"/g, "");
  const lines = sample
    .split(/\r\n?|\n/)
    .filter((line) => line.trim())
    .slice(0, 10);
  for (const delimiter of DELIMITERS) {
    const counts = lines.map((line) => line.split(delimiter).length - 1);
    const first = counts[0] ?? 0;
    if (first === 0) continue;
    const even = counts.filter((count) => count === first).length;
    const score = (even / counts.length) * 1_000 + Math.min(first, 999);
    if (score > best.score) best = { delimiter, score };
  }
  return best.delimiter;
};

/** Reads CSV as RFC 4180 has it, and what looks like it as far as it goes. */
export const parseTable = (
  source: string,
  delimiter: string,
  { maxRows = MAX_ROWS, maxColumns = MAX_COLUMNS } = {},
): ParsedTable => {
  const text = source.replace(/^\uFEFF/, "");
  const all: string[][] = [];
  let row: string[] = [];
  let moreRows = false;
  let moreColumns = false;
  let openQuote: number | null = null;
  let line = 1;
  let at = 0;

  const addCell = (cell: string) => {
    if (row.length < maxColumns) {
      row.push(
        cell.length > MAX_CELL_CHARS
          ? `${cell.slice(0, MAX_CELL_CHARS)}…`
          : cell,
      );
    } else moreColumns = true;
  };
  const addRow = () => {
    // A blank line isn't a row.
    if (row.length > 1 || row[0]) all.push(row);
    row = [];
  };

  // Ends just after the last cell; a line break at the end adds no row.
  while (at < text.length) {
    // The first line is the header.
    if (all.length > maxRows) {
      moreRows = text.slice(at).trim().length > 0;
      break;
    }
    let cell = "";
    if (text[at] === '"') {
      const started = line;
      let from = at + 1;
      for (;;) {
        const quote = text.indexOf('"', from);
        const end = quote === -1 ? text.length : quote;
        cell += text.slice(from, end);
        if (quote === -1) {
          openQuote = started;
          at = text.length;
          break;
        }
        if (text[quote + 1] !== '"') {
          at = quote + 1;
          break;
        }
        cell += '"';
        from = quote + 2;
      }
      line += cell.split("\n").length - 1;
    }
    let end = at;
    while (
      end < text.length &&
      text[end] !== delimiter &&
      text[end] !== "\n" &&
      text[end] !== "\r"
    ) {
      end++;
    }
    addCell(cell + text.slice(at, end));
    at = end;
    if (text[at] === delimiter) {
      at++;
      // The line ends with a delimiter: one more, empty cell.
      if (at === text.length) addCell("");
      continue;
    }
    if (text[at] === "\r" && text[at + 1] === "\n") at++;
    at++;
    line++;
    addRow();
  }
  if (row.length > 0) addRow();

  const [header = [], ...rows] = all;
  return { header, rows, moreRows, moreColumns, openQuote };
};

export const columnCount = ({ header, rows }: ParsedTable) =>
  rows.reduce((most, row) => Math.max(most, row.length), header.length);

/** "1,234.50", "-3", "12%" and "$5" as numbers; null for anything else. */
export const numberOf = (cell: string) => {
  const text = cell.trim();
  if (!/^[-+]?[$€£]?\d[\d,]*(?:\.\d+)?(?:e[-+]?\d+)?%?$/i.test(text)) {
    return /^[-+]?\.\d+$/.test(text) ? Number(text) : null;
  }
  if (text.includes(",") && !/^\D*\d{1,3}(?:,\d{3})+(?!\d)/.test(text)) {
    return null;
  }
  return Number(text.replace(/[$€£,%]/g, ""));
};

/** Whether everything in a column is a number, blanks aside. */
export const isNumeric = (rows: readonly string[][], column: number) => {
  let found = false;
  for (const row of rows) {
    const cell = row[column];
    if (!cell?.trim()) continue;
    if (numberOf(cell) === null) return false;
    found = true;
  }
  return found;
};

export interface Sort {
  column: number;
  direction: "ascending" | "descending";
}

const collator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});

/** The rows' order by one column; blanks stay last either way. */
export const sortRows = (
  rows: readonly string[][],
  { column, direction }: Sort,
): number[] => {
  const numeric = isNumeric(rows, column);
  const sign = direction === "ascending" ? 1 : -1;
  const keys = rows.map((row) => {
    const cell = row[column]?.trim() ?? "";
    if (!cell) return null;
    return numeric ? numberOf(cell) : cell;
  });
  return rows
    .map((_, index) => index)
    .sort((a, b) => {
      const x = keys[a];
      const y = keys[b];
      if (x === null || y === null) {
        return Number(x === null) - Number(y === null) || a - b;
      }
      const order =
        typeof x === "number" && typeof y === "number"
          ? x - y
          : collator.compare(String(x), String(y));
      return order * sign || a - b;
    });
};

/** A header click: up, then down, then the file's own order again. */
export const nextSort = (sort: Sort | null, column: number): Sort | null => {
  if (sort?.column !== column) return { column, direction: "ascending" };
  return sort.direction === "ascending"
    ? { column, direction: "descending" }
    : null;
};
