/**
 * Line endings, kept per line. The editor and the diff work on LF text; when
 * that text is saved or spliced back, each line keeps the ending it had in
 * the file (`restoreLineEndings`), so CRLF and mixed files stay as they are.
 */
import { diffLines, splitLines } from "./diff";

export type LineEnding = "LF" | "CRLF" | "Mixed";

interface RawLine {
  text: string;
  /** "\n", "\r\n", or "" for the last line. */
  eol: string;
}

/** Lines with their endings; the same count as `splitLines`. */
export const splitRawLines = (text: string): RawLine[] => {
  if (text === "") return [];
  const lines: RawLine[] = [];
  let start = 0;
  for (;;) {
    const at = text.indexOf("\n", start);
    if (at === -1) {
      lines.push({ text: text.slice(start), eol: "" });
      return lines;
    }
    const crlf = at > start && text[at - 1] === "\r";
    lines.push({
      text: text.slice(start, crlf ? at - 1 : at),
      eol: crlf ? "\r\n" : "\n",
    });
    start = at + 1;
  }
};

/** How many line breaks `text` has in all (`\n`, with or without `\r`) and how many are CRLF. */
const countLineBreaks = (text: string) => {
  let all = 0;
  let crlf = 0;
  for (
    let at = text.indexOf("\n");
    at !== -1;
    at = text.indexOf("\n", at + 1)
  ) {
    all++;
    if (at > 0 && text[at - 1] === "\r") crlf++;
  }
  return { crlf, all };
};

/** Which line endings a text uses; null when it has no line break. */
export const detectLineEnding = (text: string): LineEnding | null => {
  const { crlf, all } = countLineBreaks(text);
  if (all === 0) return null;
  if (crlf === 0) return "LF";
  return crlf === all ? "CRLF" : "Mixed";
};

/** The line break most lines use: CRLF only when it is the majority. */
export const dominantBreak = (text: string) => {
  const { crlf, all } = countLineBreaks(text);
  return crlf * 2 > all ? "\r\n" : "\n";
};

/** Every line break in `text` turned into `to`. */
export const convertLineEndings = (text: string, to: "LF" | "CRLF") =>
  text.replace(/\r\n/g, "\n").replace(/\n/g, to === "CRLF" ? "\r\n" : "\n");

/**
 * `next` (LF text, e.g. the editor's) with the line endings of `previous`
 * (the file as it was): lines that were already there keep their ending.
 * A new line takes its ending from `source` when it is an unchanged line of
 * that text (e.g. a line put back from before an agent run), else from the
 * line above it, else the file's usual one.
 */
export const restoreLineEndings = (
  previous: string,
  next: string,
  source?: string,
) => {
  const plain = next.replace(/\r\n/g, "\n");
  if (!previous.includes("\r") && !source?.includes("\r")) return plain;

  const nextLines = splitLines(plain);
  const prevLines = splitRawLines(previous);
  const fallback = dominantBreak(previous);

  /** Endings from `source` for lines of `next` that are unchanged there. */
  const fromSource = new Map<number, string>();
  if (source?.includes("\r")) {
    const sourceLines = splitRawLines(source);
    for (const line of diffLines(
      sourceLines.map((l) => l.text),
      nextLines,
    )) {
      if (line.type === "context" && line.oldNo && line.newNo) {
        fromSource.set(line.newNo - 1, sourceLines[line.oldNo - 1].eol);
      }
    }
  }

  const endings: string[] = [];
  for (const line of diffLines(
    prevLines.map((l) => l.text),
    nextLines,
  )) {
    if (line.type === "del") continue;
    const index = line.newNo! - 1;
    endings[index] =
      line.type === "context"
        ? prevLines[line.oldNo! - 1].eol
        : (fromSource.get(index) ?? endings[index - 1] ?? "");
  }

  // Every line but the last ends with a break; the last never does.
  return nextLines
    .map((text, index) => {
      if (index === nextLines.length - 1) return text;
      return text + (endings[index] || fallback);
    })
    .join("");
};
