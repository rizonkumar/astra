import { cutText } from "../../../../convex/lib/text";

/** A line of a file's diff, as GitHub's `patch` describes it. */
export interface PatchLine {
  type: "add" | "del" | "context";
  /** Its line number in the new version; null for a deleted line. */
  line: number | null;
  text: string;
}

export interface PatchHunk {
  header: string;
  lines: PatchLine[];
}

const HUNK = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

/** Reads the hunks GitHub gives for one changed file. */
export const parsePatch = (patch: string): PatchHunk[] => {
  const hunks: PatchHunk[] = [];
  let next = 0;
  for (const raw of patch.split("\n")) {
    const start = HUNK.exec(raw);
    if (start) {
      next = Number(start[1]);
      hunks.push({ header: raw, lines: [] });
      continue;
    }
    const hunk = hunks.at(-1);
    // "\ No newline at end of file" is about the line before it.
    if (!hunk || raw.startsWith("\\")) continue;
    const text = raw.slice(1);
    if (raw.startsWith("-")) hunk.lines.push({ type: "del", line: null, text });
    else {
      const type = raw.startsWith("+") ? "add" : "context";
      hunk.lines.push({ type, line: next++, text });
    }
  }
  return hunks;
};

const SIGN = { add: "+", del: "-", context: " " } as const;

/** The diff for the model, with the new line numbers written out. */
export const formatPatch = (patch: string) =>
  parsePatch(patch)
    .map(({ header, lines }) =>
      [
        header,
        ...lines.map(
          ({ type, line, text }) =>
            `${String(line ?? "").padStart(5)} ${SIGN[type]} ${text}`,
        ),
      ].join("\n"),
    )
    .join("\n");

/** Lines shown above the one a comment is on. */
const LINES_BEFORE = 3;
const MAX_LINE_CHARS = 200;

/**
 * The diff up to `line`, for the comment's card: null when the line isn't
 * part of the diff, where GitHub takes no comments.
 */
export const snippetAt = (patch: string, line: number) => {
  for (const { lines } of parsePatch(patch)) {
    const index = lines.findIndex((item) => item.line === line);
    if (index === -1) continue;
    return lines
      .slice(Math.max(0, index - LINES_BEFORE), index + 1)
      .map((item) => ({
        ...item,
        text: cutText(item.text, 0, MAX_LINE_CHARS),
      }));
  }
  return null;
};

/** "12-18, 40-52": the lines of the new version that take comments. */
export const commentableLines = (patch: string) =>
  parsePatch(patch)
    .map(({ lines }) => lines.flatMap(({ line }) => line ?? []))
    .filter((lines) => lines.length > 0)
    .map((lines) => `${lines[0]}-${lines[lines.length - 1]}`)
    .join(", ");
