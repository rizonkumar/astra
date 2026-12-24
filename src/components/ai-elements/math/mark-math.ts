/**
 * Finds the formulas in Markdown and turns each into inline code with a mark
 * in front, before the parser sees it: `_`, `*` and `\\` in a formula would
 * otherwise be read as Markdown. `readFormula` reads such a code back.
 *
 * `$` is money, shell and templates far more often than math, so `$…$` is
 * only taken where it clearly is a formula. Code, links and HTML are skipped.
 */

export interface Formula {
  tex: string;
  /** On a line of its own rather than in the text. */
  display: boolean;
  /** Still being written. */
  pending: boolean;
  /** As it was written, with its delimiters. */
  source: string;
}

const MARK = "\uE000";
/** What may not be in the code that stands for a formula, and what does. */
const ENCODED: Record<string, string> = {
  "`": "\uE001",
  "|": "\uE002",
  "\n": "\uE003",
};
const DECODED = Object.fromEntries(
  Object.entries(ENCODED).map(([char, code]) => [code, char]),
);

const DELIMITERS = {
  "[": ["\\[", "\\]"],
  "(": ["\\(", "\\)"],
  D: ["$$", "$$"],
  S: ["$", "$"],
} as const;
type Delimiter = keyof typeof DELIMITERS;

const encode = (
  delimiter: Delimiter,
  tex: string,
  { display, pending = false }: { display: boolean; pending?: boolean },
) =>
  `\`${MARK}${delimiter}${display ? "b" : "i"}${pending ? "p" : "c"}${tex.replace(/[`|\n]/g, (char) => ENCODED[char])}\``;

const FORMULA = /^\uE000([[(DS])([bi])([pc])([^]*)$/;

/** The formula an inline code stands for, or null for any other code. */
export const readFormula = (code: string): Formula | null => {
  const match = FORMULA.exec(code);
  if (!match) return null;
  const tex = match[4].replace(/[\uE001-\uE003]/g, (char) => DECODED[char]);
  const [open, close] = DELIMITERS[match[1] as Delimiter];
  const pending = match[3] === "p";
  return {
    tex: tex.trim(),
    display: match[2] === "b",
    pending,
    source: `${open}${tex}${pending ? "" : close}`,
  };
};

const FUNCTIONS =
  /\b(?:sin|cos|tan|cot|sec|csc|sinh|cosh|tanh|arcsin|arccos|arctan|log|ln|lg|exp|lim|max|min|sup|inf|det|dim|ker|gcd|lcm|mod|arg|var|cov)\b/gi;
/** Two letters are a product ("ab") unless they are a word. */
const SHORT_WORD =
  /\b(?:to|or|is|in|at|by|of|on|an|as|if|no|so|us|we|it|be|do|go|up|vs|me|my|he|id|ok|per)\b/i;
const COMMAND = /\\[A-Za-z]+|\\[{},;:!|\\]/;
/** x^2, x_1, x_{ij}, but not snake_case. */
const SCRIPT =
  /[\w)\]}]\^[\w{(\\*+'-]|(?:^|[^A-Za-z_])[A-Za-z]_(?:[{\\]|[A-Za-z0-9](?![A-Za-z_]))/;
const SYMBOLS_ONLY =
  /^[\sA-Za-z0-9\u0370-\u03FF+\-*/=<>≤≥≠≈±∓×÷·→∞∈∑∏∫√.,;:()[\]|!'′]+$/;

/** Whether the text between two `$` can only be a formula. */
export const looksLikeMath = (text: string) => {
  const tex = text.trim();
  if (!tex) return false;
  if (COMMAND.test(tex)) return true;
  // "${name}" in a template.
  if (tex.startsWith("{")) return false;
  if (SCRIPT.test(tex)) return true;
  if (/^-?\d+(?:[.,]\d+)*$/.test(tex)) return true;
  if (/^[A-Za-z\u0370-\u03FF]'*$/.test(tex)) return true;
  if (!SYMBOLS_ONLY.test(tex)) return false;
  const rest = tex.replace(FUNCTIONS, " ");
  return (
    /[+\-*/=<>≤≥≠≈±∓×÷·→∈()[\]|!∞√∑∏∫,]/.test(tex) &&
    /[A-Za-z\u0370-\u03FF=+*<>]/.test(tex) &&
    !/[A-Za-z]{3,}/.test(rest) &&
    !SHORT_WORD.test(rest)
  );
};

/** Escaped brackets around words, "\(optional\)" or "\[WIP\]", are no formula. */
const isProse = (text: string) =>
  !COMMAND.test(text) &&
  !SCRIPT.test(text) &&
  !/[=+*/<>]/.test(text) &&
  /[A-Za-z]{3,}/.test(text.replace(FUNCTIONS, " "));

const MAX_INLINE = 2_000;
const MAX_BLOCK = 8_000;
/** Characters looked through for closing delimiters, per text. */
const MAX_LOOKED = 1_000_000;

/** Quotes and list markers a line may start with. */
const PREFIX = /(?:[ \t]*(?:>|[-*+][ \t]|\d{1,9}[.)][ \t]))*[ \t]*/y;
const LIST_ITEM = /^[ \t>]*(?:[-*+]|\d{1,9}[.)])[ \t]/;
const FENCE = /(`{3,})[^`\n]*(?=\n|$)|(~{3,})[^\n]*/y;
const RAW_HTML = /<(script|pre|style|textarea)\b/iy;
const HTML_BLOCK =
  /<\/?(?:address|article|aside|blockquote|body|center|details|dialog|dd|div|dl|dt|fieldset|figcaption|figure|footer|form|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|nav|ol|optgroup|option|p|param|section|source|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul)(?=[\s/>]|$)|<\/?[a-z][^<>\n]*>[ \t]*(?=\n|$)/iy;
const LINK_DEFINITION = /\[[^\]\n]+\]:[ \t]/y;
const BLANK = /\n[ \t>]*(?=\n|$)/g;
const FENCE_INSIDE = /\n[ \t>]*(?:```|~~~)/;

const SPECIAL = /[`\\$<\]\n]|\bhttps?:\/\//g;
/** HTML that goes on to an end of its own; the rest is a single tag. */
const HTML_PAIRS: [RegExp, string][] = [
  [/<code\b/iy, "</code>"],
  [/<!--/y, "-->"],
];
const HTML = /<\/?[a-z][\w:-]*(?:\s[^<>]*)?>|<[a-z][a-z\d+.-]*:[^\s<>]*>/iy;
const LINK_TARGET =
  /\]\([ \t]*(?:<[^<>\n]*>|(?:[^()\s\\]|\\.|\([^()\s]*\))*)(?:\s+(?:"[^"]*"|'[^']*'))?[ \t]*\)/y;
const URL_REST = /[^\s<>]*/y;

const stickyAt = (pattern: RegExp, text: string, at: number) => {
  pattern.lastIndex = at;
  return pattern.exec(text);
};

interface Options {
  /** More of the text is to come: a formula still open is held as one. */
  streaming?: boolean;
  /** Keeps what follows on its line, for views that scroll by line number. */
  keepLines?: boolean;
}

export const markMath = (
  markdown: string,
  { streaming = false, keepLines = false }: Options = {},
): string => {
  if (!/\$|\\[([]/.test(markdown) && !(streaming && markdown.endsWith("\\"))) {
    return markdown;
  }
  const text = markdown.replace(/[\uE000-\uE003]/g, "").replace(/\r\n/g, "\n");
  const end = text.length;
  let out = "";
  /** Whether `out` ends in a backtick; asking `out` itself is slow. */
  let afterTick = false;
  let at = 0;
  let looked = 0;
  let inList = false;
  let afterBlank = true;
  /** Of the line being read. */
  let prefix = "";
  let contentStart = 0;
  let tableRow = false;

  /**
   * Where something next is from `from` on, or the end. Asked for ever later
   * places, so the last answer holds until it is passed.
   */
  const answers = new Map<string | RegExp, { from: number; next: number }>();
  const nextOf = (what: string | RegExp, from: number) => {
    const known = answers.get(what);
    if (known && known.from <= from && from <= known.next) return known.next;
    let next: number;
    if (typeof what === "string") {
      next = text.indexOf(what, from);
      if (next === -1) next = end;
    } else {
      what.lastIndex = from;
      next = what.exec(text)?.index ?? end;
    }
    answers.set(what, { from, next });
    return next;
  };
  const lineEnd = (from: number) => nextOf("\n", from);
  const copyTo = (next: number) => {
    if (next > at) afterTick = text[next - 1] === "`";
    out += text.slice(at, next);
    at = next;
  };

  /** Skips blocks where nothing is a formula; true when it did. */
  const skipBlock = () => {
    const stop = lineEnd(at);
    const blank = text.slice(at, stop).trim() === "";
    const item = LIST_ITEM.test(text.slice(at, stop));
    const indented = /^(?: {4}| {0,3}\t)/.test(text.slice(at, at + 4));
    if (item && !(indented && !inList)) inList = true;
    else if (!blank && afterBlank && !/^[ \t]/.test(text[at])) inList = false;
    const code = indented && !blank && afterBlank && !inList;
    // The next line of indented code is code too.
    afterBlank = blank || code;
    if (blank || code) {
      copyTo(stop);
      return true;
    }

    prefix = stickyAt(PREFIX, text, at)?.[0] ?? "";
    contentStart = at + prefix.length;
    tableRow = text[contentStart] === "|";
    const quoted = prefix.includes(">");

    const fence = stickyAt(FENCE, text, contentStart);
    if (fence) {
      const mark = fence[1] ?? fence[2];
      let next = stop;
      while (next < end) {
        const from = next + 1;
        const line = text.slice(from, lineEnd(from));
        if (quoted && !/^[ \t]*>/.test(line)) break;
        next = from + line.length;
        const closing = line.replace(/^[ \t>]+/, "").trimEnd();
        if (
          closing.length >= mark.length &&
          closing === mark[0].repeat(closing.length)
        ) {
          break;
        }
      }
      copyTo(next);
      return true;
    }
    const raw = stickyAt(RAW_HTML, text, contentStart);
    if (raw) {
      const close = text
        .slice(contentStart)
        .search(new RegExp(`</${raw[1]}>`, "i"));
      copyTo(close === -1 ? end : lineEnd(contentStart + close));
      return true;
    }
    if (stickyAt(HTML_BLOCK, text, contentStart)) {
      copyTo(nextOf(BLANK, contentStart));
      return true;
    }
    if (stickyAt(LINK_DEFINITION, text, contentStart)) {
      copyTo(stop);
      return true;
    }
    copyTo(contentStart);
    return false;
  };

  /** Where `close` is from `from` on, past escaped characters; -1 without. */
  const findClose = (close: string, from: number, limit: number) => {
    const until = Math.min(limit, end);
    // Cheap for the common case that there is none.
    if (nextOf(close, from) >= until || looked > MAX_LOOKED) return -1;
    let index = from;
    while (index < until) {
      if (text.startsWith(close, index)) {
        looked += index - from;
        return index;
      }
      index += text[index] === "\\" ? 2 : 1;
    }
    looked += until - from;
    return -1;
  };

  /** The formula's text without the quote marks its lines start with. */
  const inner = (from: number, to: number) => {
    const depth = prefix.split(">").length - 1;
    const tex = text.slice(from, to);
    return depth === 0
      ? tex
      : tex.replace(
          new RegExp(`\\n(?:[ \\t]*>){1,${depth}}[ \\t]?`, "g"),
          "\n",
        );
  };

  const put = (
    delimiter: Delimiter,
    from: number,
    to: number,
    next: number,
    options: { display: boolean; pending?: boolean },
  ) => {
    // Its own backticks would run together with these.
    if (afterTick || text[next] === "`") return false;
    out += encode(delimiter, inner(from, to), options);
    afterTick = true;
    if (keepLines) {
      const lines = text.slice(at, next).split("\n").length - 1;
      if (lines > 0) afterTick = false;
      out += `\n${prefix.includes(">") ? prefix : ""}`.repeat(lines);
    }
    at = next;
    return true;
  };

  /** What is still being written, up to the end of the text. */
  const putPending = (delimiter: Delimiter, from: number, display: boolean) => {
    // The closing delimiter may have come halfway.
    const tex = text.slice(from).replace(/(?<!\\)(?:\\|\$)$/, "");
    if (tex.trim() === "") {
      at = end;
      return true;
    }
    return put(delimiter, from, from + tex.length, end, {
      display,
      pending: true,
    });
  };

  /** `\(…\)` and `\[…\]`. */
  const readBracket = (open: "(" | "[") => {
    const from = at + 2;
    const block = open === "[";
    const stop = block
      ? from + MAX_BLOCK
      : Math.min(nextOf(BLANK, from), from + MAX_INLINE);
    const close = findClose(block ? "\\]" : "\\)", from, stop);
    if (close === -1) {
      if (!streaming || stop < end) return false;
      const rest = text.slice(from);
      if (isProse(rest) || (block && FENCE_INSIDE.test(rest))) return false;
      return putPending(open, from, block && !tableRow);
    }
    const tex = text.slice(from, close);
    if (!tex.trim() || isProse(tex) || FENCE_INSIDE.test(tex)) return false;
    // "\[1\]" is a reference, "\[text\](…)" shows how a link is written.
    if (block && (/^\s*\d+\s*$/.test(tex) || text[close + 2] === "(")) {
      return false;
    }
    if (tableRow && tex.includes("\n")) return false;
    return put(open, from, close, close + 2, { display: block && !tableRow });
  };

  const readDouble = () => {
    const from = at + 2;
    const first = at === contentStart;
    const lineStop = lineEnd(from);
    const stop = first ? from + MAX_BLOCK : lineStop;
    const close = findClose("$$", from, stop);
    if (close === -1) {
      if (!streaming || stop < end) return false;
      const rest = text.slice(from);
      if (FENCE_INSIDE.test(rest) || (!first && !looksLikeMath(rest))) {
        return false;
      }
      return putPending("D", from, first);
    }
    const tex = text.slice(from, close);
    const lines = tex.includes("\n");
    if (!tex.trim() || FENCE_INSIDE.test(tex)) return false;
    if (!looksLikeMath(tex) && (isProse(tex) || !/[=+<>]/.test(tex))) {
      return false;
    }
    const alone =
      first && /^[ \t]*$/.test(text.slice(close + 2, lineEnd(close + 2)));
    return put("D", from, close, close + 2, {
      display: (lines || alone) && !tableRow,
    });
  };

  const readSingle = () => {
    const from = at + 1;
    const before = text[at - 1] ?? "";
    // "US$", "a$b", and nothing after it to start with.
    if (/[\w$]/.test(before) || /[\s$]/.test(text[from] ?? " ")) return false;
    const stop = Math.min(lineEnd(from), from + MAX_INLINE);
    const close = findClose("$", from, stop);
    if (close === -1) {
      if (!streaming || stop < end) return false;
      const rest = text.slice(from);
      return /\\[A-Za-z]{2,}|[\w)]\^/.test(rest) && !rest.includes("`")
        ? putPending("S", from, false)
        : false;
    }
    const tex = text.slice(from, close);
    if (
      /\s$/.test(tex) ||
      tex.includes("`") ||
      /[\w$]/.test(text[close + 1] ?? "") ||
      !looksLikeMath(tex)
    ) {
      return false;
    }
    return put("S", from, close, close + 1, { display: false });
  };

  /** An inline code, whole; an open one while streaming runs to the end. */
  const skipCode = () => {
    let from = at;
    while (text[from] === "`") from += 1;
    const ticks = from - at;
    const stop = nextOf(BLANK, from);
    for (let index = from; index < stop;) {
      const open = text.indexOf("`", index);
      if (open === -1 || open >= stop) break;
      let close = open;
      while (text[close] === "`") close += 1;
      if (close - open === ticks) return copyTo(close);
      index = close;
    }
    copyTo(streaming && stop === end ? end : from);
  };

  let lineStart = true;
  while (at < end) {
    if (lineStart) {
      lineStart = false;
      if (skipBlock()) {
        if (at < end) copyTo(at + 1);
        lineStart = true;
        continue;
      }
    }
    copyTo(nextOf(SPECIAL, at));
    if (at >= end) break;
    const char = text[at];
    if (char === "\n") {
      copyTo(at + 1);
      lineStart = true;
    } else if (char === "`") {
      skipCode();
    } else if (char === "\\") {
      const next = text[at + 1];
      // Half a delimiter: the rest comes in a moment.
      if (next === undefined && streaming) break;
      if ((next === "(" || next === "[") && readBracket(next)) continue;
      copyTo(Math.min(at + (next === "\n" ? 1 : 2), end));
    } else if (char === "$") {
      if (text[at + 1] === "$") {
        if (!readDouble()) copyTo(at + 2);
      } else if (
        at + 1 === end &&
        streaming &&
        !/\w/.test(text[at - 1] ?? "")
      ) {
        break;
      } else if (!readSingle()) copyTo(at + 1);
    } else if (char === "<") {
      const pair = HTML_PAIRS.find(([open]) => stickyAt(open, text, at));
      const close = pair ? nextOf(pair[1], at) : end;
      const tag = stickyAt(HTML, text, at);
      if (pair && close < end) copyTo(close + pair[1].length);
      else copyTo(at + (tag?.[0].length ?? 1));
    } else if (char === "]") {
      const target = stickyAt(LINK_TARGET, text, at);
      copyTo(at + (target?.[0].length ?? 1));
    } else {
      copyTo(at + (stickyAt(URL_REST, text, at)?.[0].length ?? 1));
    }
  }
  return out;
};
