import type { DatabaseColumn } from "./types";

type Cell = string | null;

/** Longer values are cut by the database, so they never reach the server. */
export const MAX_CELL_CHARS = 500;

export const cutCell = (cell: Cell, max: number): Cell =>
  cell !== null && cell.length > max ? `${cell.slice(0, max)}…` : cell;

/** Whether only the start of a listed value is there. */
export const isCut = (cell: Cell) =>
  cell !== null && cell.length > MAX_CELL_CHARS && cell.endsWith("…");

const NEEDS_QUOTES = /^$|^\s|\s$|[",\r\n]/;

/** As Postgres writes it: null is nothing at all, empty text is `""`. */
const csvCell = (cell: Cell) => {
  if (cell === null) return "";
  return NEEDS_QUOTES.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell;
};

export const csvLine = (cells: Cell[]) => `${cells.map(csvCell).join(",")}\r\n`;

const NUMBER = /^(smallint|integer|bigint|numeric|real|double precision)/;

/** A value as JSON has it, unless that would change it: long numbers stay text. */
const jsonValue = (cell: Cell, type: string): unknown => {
  if (cell === null) return null;
  if (type === "boolean") return cell === "true";
  if (NUMBER.test(type) && !type.endsWith("[]")) {
    const number = Number(cell);
    return String(number) === cell && Number.isFinite(number) ? number : cell;
  }
  if (type === "json" || type === "jsonb") {
    try {
      return JSON.parse(cell);
    } catch {
      return cell;
    }
  }
  return cell;
};

export const rowAsJson = (columns: DatabaseColumn[], row: Cell[]) =>
  JSON.stringify(
    Object.fromEntries(
      columns.map(({ name, type }, index) => [
        name,
        jsonValue(row[index] ?? null, type),
      ]),
    ),
    null,
    2,
  );
