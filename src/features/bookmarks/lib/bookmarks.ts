/** A marked line, with enough of its text to find it again if it moved. */
export interface Bookmark {
  /** 1-based. */
  line: number;
  /** The line and what follows it; "…" ends one that was cut. */
  lines: string[];
}

/** The marks of one copy of the project (main or a branch), by file. */
export type FileBookmarks = Record<string, Bookmark[]>;

const CONTEXT_LINES = 3;
const MAX_LINE_CHARS = 200;

const cut = (text: string) =>
  text.length > MAX_LINE_CHARS ? `${text.slice(0, MAX_LINE_CHARS)}…` : text;

/** What to keep of the text around a marked line. */
export const bookmarkAt = (
  line: number,
  lineCount: number,
  textOf: (line: number) => string,
): Bookmark => {
  const lines: string[] = [];
  for (
    let number = line;
    number <= lineCount && number < line + CONTEXT_LINES;
    number++
  ) {
    lines.push(cut(textOf(number)));
  }
  return { line, lines };
};

export const sameBookmarks = (a: readonly Bookmark[], b: readonly Bookmark[]) =>
  a.length === b.length &&
  a.every(
    ({ line, lines }, index) =>
      line === b[index].line &&
      lines.length === b[index].lines.length &&
      lines.every((text, at) => text === b[index].lines[at]),
  );

/** What a browser kept, without anything that isn't a bookmark. */
export const readBookmarks = (value: unknown): Bookmark[] =>
  Array.isArray(value)
    ? value.flatMap((item: Partial<Bookmark> | null) =>
        item &&
        Number.isInteger(item.line) &&
        item.line! > 0 &&
        Array.isArray(item.lines) &&
        item.lines.every((text) => typeof text === "string")
          ? [{ line: item.line!, lines: item.lines }]
          : [],
      )
    : [];

export interface PlacedBookmark extends Bookmark {
  /** A file id, or the key of a file only a branch has. */
  fileId: string;
  path: string;
}

export const comparePaths = (a: string, b: string) =>
  a.localeCompare(b, undefined, { numeric: true });

/** Every mark whose file is known, by path and then by line. */
export const placeBookmarks = (
  files: FileBookmarks,
  pathOf: (fileId: string) => string | undefined,
): PlacedBookmark[] =>
  Object.entries(files)
    .flatMap(([fileId, marks]) => {
      const path = pathOf(fileId);
      return path === undefined
        ? []
        : marks.map((mark) => ({ ...mark, fileId, path }));
    })
    .sort((a, b) => comparePaths(a.path, b.path) || a.line - b.line);

/**
 * The mark after (1) or before (-1) a place, starting over at the end. Without
 * a place, the first or the last one.
 */
export const stepBookmark = (
  marks: readonly PlacedBookmark[],
  from: { path: string; line: number } | null,
  direction: 1 | -1,
): PlacedBookmark | null => {
  if (marks.length === 0) return null;
  const ordered = direction === 1 ? marks : [...marks].reverse();
  if (!from) return ordered[0];
  const beyond = ordered.find(
    (mark) =>
      (comparePaths(mark.path, from.path) || mark.line - from.line) *
        direction >
      0,
  );
  return beyond ?? ordered[0];
};

/** The marks of the files that are still there; the same object if all are. */
export const pruneBookmarks = (
  files: FileBookmarks,
  exists: (fileId: string) => boolean,
): FileBookmarks => {
  const kept = Object.entries(files).filter(([fileId]) => exists(fileId));
  return kept.length === Object.keys(files).length
    ? files
    : Object.fromEntries(kept);
};
