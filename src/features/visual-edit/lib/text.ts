import { CannotEdit } from "./types";
import type { TextEdit } from "./edits";

/** Whitespace a page folds into one space; a no-break space isn't. */
const SPACES = /[ \t\r\n\f]+/g;
export const squash = (text: string) =>
  text.replace(SPACES, " ").replace(/^ | $/g, "");

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
  copy: "©",
  reg: "®",
  trade: "™",
  hellip: "…",
  mdash: "—",
  ndash: "–",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  laquo: "«",
  raquo: "»",
  bull: "•",
  middot: "·",
  times: "×",
  divide: "÷",
  larr: "←",
  rarr: "→",
  uarr: "↑",
  darr: "↓",
  deg: "°",
  euro: "€",
  pound: "£",
  yen: "¥",
  cent: "¢",
  sect: "§",
  check: "✓",
  star: "☆",
  hearts: "♥",
};

export type TextMode = "jsx" | "html" | '"' | "'" | "`";

/** One character on the page and the source it is written with. */
export interface SourceChar {
  char: string;
  from: number;
  to: number;
  mode: TextMode;
}

const decode = (name: string) => {
  if (name[0] !== "#") return ENTITIES[name] ?? null;
  const code = /^#x/i.test(name)
    ? parseInt(name.slice(2), 16)
    : parseInt(name.slice(1), 10);
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : null;
};

/** The characters of markup text between `from` and `to`. */
export const readMarkup = (
  source: string,
  from: number,
  to: number,
  mode: "jsx" | "html",
): SourceChar[] => {
  const chars: SourceChar[] = [];
  const text = source.slice(from, to);
  const token = /&(#x[\da-f]+|#\d+|\w+);|[ \t\r\n\f]+|[^&\s]|[\s\S]/giuy;
  for (const match of text.matchAll(token)) {
    const start = from + match.index;
    const end = start + match[0].length;
    if (match[1]) {
      const char = decode(match[1]);
      if (char) chars.push({ char, from: start, to: end, mode });
      else {
        for (let at = start; at < end; at++) {
          chars.push({ char: source[at], from: at, to: at + 1, mode });
        }
      }
    } else if (/^[ \t\r\n\f]/.test(match[0])) {
      // JSX drops the space around a line break at either end of the text.
      const atEnd = start === from || end === to;
      if (mode === "jsx" && atEnd && match[0].includes("\n")) continue;
      chars.push({ char: " ", from: start, to: end, mode });
    } else chars.push({ char: match[0], from: start, to: end, mode });
  }
  return chars;
};

/** The characters of a plain string literal, or null when it has escapes. */
export const readLiteral = (
  source: string,
  from: number,
  to: number,
): SourceChar[] | null => {
  const quote = source[from] as '"' | "'" | "`";
  const inner = source.slice(from + 1, to - 1);
  if (/[\\\r\n]/.test(inner)) return null;
  return [...inner].reduce<SourceChar[]>((chars, char) => {
    const start = chars.at(-1)?.to ?? from + 1;
    chars.push({ char, from: start, to: start + char.length, mode: quote });
    return chars;
  }, []);
};

const escapeFor = (text: string, mode: TextMode) => {
  if (mode === "jsx" || mode === "html") {
    const plain = text
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/\u00a0/g, "&nbsp;");
    return mode === "html"
      ? plain
      : plain.replace(/\{/g, "&#123;").replace(/\}/g, "&#125;");
  }
  const escaped = text.replaceAll("\\", "\\\\").replaceAll(mode, `\\${mode}`);
  return mode === "`" ? escaped.replaceAll("${", "\\${") : escaped;
};

const show = (chars: SourceChar[]) => chars.map(({ char }) => char).join("");

/** The text as the page shows it. */
export const shownText = (chars: SourceChar[]) => squash(show(chars));

/**
 * Changes only the characters that differ, so entities, line breaks and
 * indentation around them stay. `insertAt` is for an element with no text yet.
 */
export const editText = (
  chars: SourceChar[],
  next: string,
  insertAt: number,
  emptyMode: "jsx" | "html",
): TextEdit | null => {
  const wanted = [...squash(next)];
  let start = 0;
  let end = chars.length;
  while (start < end && chars[start].char === " ") start++;
  while (end > start && chars[end - 1].char === " ") end--;
  const now = chars.slice(start, end);
  if (now.length === 0) {
    if (wanted.length === 0) return null;
    const at = chars[0]?.from ?? insertAt;
    return {
      from: at,
      to: chars.at(-1)?.to ?? insertAt,
      text: escapeFor(wanted.join(""), chars[0]?.mode ?? emptyMode),
    };
  }
  const max = Math.min(now.length, wanted.length);
  let head = 0;
  while (head < max && now[head].char === wanted[head]) head++;
  let tail = 0;
  while (
    tail < max - head &&
    now.at(-1 - tail)!.char === wanted.at(-1 - tail)
  ) {
    tail++;
  }
  const removed = now.slice(head, now.length - tail);
  const added = wanted.slice(head, wanted.length - tail).join("");
  if (removed.length === 0 && !added) return null;
  const beside = removed[0] ?? now[head - 1] ?? now[head];
  if (removed.some(({ mode }) => mode !== beside.mode)) {
    throw new CannotEdit("This text is written in several pieces in the code.");
  }
  const from = removed[0]?.from ?? (head > 0 ? now[head - 1].to : now[0].from);
  const to = removed.at(-1)?.to ?? from;
  // Two literals side by side have code between them.
  const gap = removed.some(
    (char, index) => index > 0 && removed[index - 1].to !== char.from,
  );
  if (gap) {
    throw new CannotEdit("This text is written in several pieces in the code.");
  }
  return { from, to, text: escapeFor(added, beside.mode) };
};
