/** A reply as it is read aloud: short parts of plain text, in order. */
import { parseFence } from "@/components/ai-elements/code/fence";
import { markMath, readFormula } from "@/components/ai-elements/math/mark-math";

/** Chrome goes silent in the middle of longer ones. */
export const MAX_PART_CHARS = 200;

const FENCE = /^[ \t>]*(`{3,}|~{3,})(.*)$/;
const TABLE_RULE =
  /^[ \t>]*\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;
const RULE =
  /^[ \t>]*(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,}|=+[ \t]*)$/;
const LINK_DEFINITION = /^[ \t>]*\[[^\]]+\]:[ \t]/;
const MARKER =
  /^[ \t>]*(?:(#{1,6})[ \t]+|(?:[-*+]|\d{1,9}[.)])[ \t]+(?:\[[ xX]\][ \t]+)?)?/;
const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  nbsp: " ",
};

const nameOfFence = (info: string) => {
  const [word = "", ...rest] = info.trim().split(/\s+/);
  const fence = parseFence(word, rest.join(" "));
  if (fence.languageName === "mermaid") return "Diagram, skipped.";
  if (fence.languageName === "math") return "Formula, skipped.";
  const what =
    fence.path?.split("/").pop() ?? fence.language?.label ?? fence.languageName;
  return what ? `Code block, ${what}, skipped.` : "Code block, skipped.";
};

/** Short plain formulas are read; the rest is only named. */
const speakCode = (code: string) => {
  const formula = readFormula(code);
  if (!formula) return code;
  return !formula.display && /^[\w\s=+.,()-]{1,40}$/.test(formula.tex)
    ? formula.tex
    : "formula";
};

/** Holds code out of the way of the clean-up around it. */
const HELD = /\uE010(\d+)\uE010/g;

const speakInline = (text: string) => {
  const held: string[] = [];
  return text
    .replace(/\uE010/g, "")
    .replace(/(`+)([^]*?[^`])\1(?!`)/g, (_, _ticks, code: string) => {
      held.push(speakCode(code.trim()));
      return `\uE010${held.length - 1}\uE010`;
    })
    .replace(/<!--[^]*?-->|<\/?[a-z][^<>]*>/gi, (tag) =>
      /^<https?:/i.test(tag) ? tag.slice(1, -1) : "",
    )
    .replace(/!\[([^\]]*)\](?:\([^)]*\)|\[[^\]]*\])/g, (_, alt: string) =>
      alt ? `Image: ${alt}` : "Image",
    )
    .replace(/\[\^[^\]]+\]/g, "")
    .replace(/\[([^\]]+)\](?:\([^)]*\)|\[[^\]]*\])/g, "$1")
    .replace(/\bhttps?:\/\/([^\s/)>\]]+)[^\s)>\]]*/g, "link to $1")
    .replace(/\\([!-/:-@[-`{-~])/g, "$1")
    .replace(/(\*\*|__|~~)(?=\S)([^]*?\S)\1/g, "$2")
    .replace(/(^|[^\w*])\*(?=\S)([^*]*?\S)\*(?![\w*])/g, "$1$2")
    .replace(/(^|[^\w])_(?=\S)([^_]*?\S)_(?!\w)/g, "$1$2")
    .replace(/&(\w+);/g, (entity, name: string) => ENTITIES[name] ?? entity)
    .replace(HELD, (_, index: string) => held[Number(index)] ?? "")
    .replace(/\s+/g, " ")
    .trim();
};

/** A heading or list item without a full stop still ends there. */
const ended = (text: string) =>
  /[.!?:;…。！？]["')\]”’»]*$/.test(text) ? text : `${text}.`;

/** Headings, paragraphs, items, rows and the names of what is skipped. */
const speechBlocks = (markdown: string) => {
  const lines = markMath(markdown).split("\n");
  const blocks: string[] = [];
  let open: string[] = [];
  const flush = () => {
    const text = speakInline(open.join(" "));
    open = [];
    if (/[\p{L}\p{N}]/u.test(text)) blocks.push(ended(text));
  };

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const fence = FENCE.exec(line);
    if (fence && !(fence[1][0] === "`" && fence[2].includes("`"))) {
      flush();
      blocks.push(nameOfFence(fence[2]));
      const close = new RegExp(
        `^[ \\t>]*\\${fence[1][0]}{${fence[1].length},}[ \\t]*$`,
      );
      do index += 1;
      while (index < lines.length && !close.test(lines[index]));
      continue;
    }
    if (!line.replace(/[ \t>]/g, "")) {
      flush();
      continue;
    }
    if (line.includes("|") && TABLE_RULE.test(lines[index + 1] ?? "")) {
      flush();
      for (; lines[index]?.includes("|"); index += 1) {
        if (TABLE_RULE.test(lines[index])) continue;
        open = [
          lines[index]
            .replace(/^[ \t>]*\|?|\|?[ \t]*$/g, "")
            .split(/(?<!\\)\|/)
            .map((cell) => cell.trim())
            .filter(Boolean)
            .join(", "),
        ];
        flush();
      }
      index -= 1;
      continue;
    }
    if (RULE.test(line) || LINK_DEFINITION.test(line)) {
      flush();
      continue;
    }
    const marker = MARKER.exec(line)?.[0] ?? "";
    const begins = /[^ \t>]/.test(marker);
    if (begins) flush();
    open.push(line.slice(marker.length).trim());
    if (/#/.test(marker)) flush();
  }
  flush();
  return blocks;
};

const sentencesOf = (text: string) => {
  if (typeof Intl.Segmenter === "function") {
    const segmenter = new Intl.Segmenter(undefined, {
      granularity: "sentence",
    });
    return [...segmenter.segment(text)].map(({ segment }) => segment);
  }
  return text.match(/[^.!?。！？]+(?:[.!?。！？]+["')\]]*\s*|$)/g) ?? [text];
};

/** Cuts at a comma or a space where it can, never inside a character. */
const cut = (text: string) => {
  const parts: string[] = [];
  let rest = text;
  while (rest.length > MAX_PART_CHARS) {
    const head = rest.slice(0, MAX_PART_CHARS);
    const comma = Math.max(
      ...[", ", "; ", ": ", "，", "、"].map((mark) => head.lastIndexOf(mark)),
    );
    const space = head.lastIndexOf(" ");
    let at = MAX_PART_CHARS;
    if (comma > MAX_PART_CHARS / 2) at = comma + 1;
    else if (space > 0) at = space + 1;
    else if (/[\uD800-\uDBFF]$/.test(head)) at -= 1;
    parts.push(rest.slice(0, at));
    rest = rest.slice(at);
  }
  return [...parts, rest];
};

/** What to say, one short part after the other. */
export const speechParts = (markdown: string): string[] => {
  const parts: string[] = [];
  for (const block of speechBlocks(markdown)) {
    let part = "";
    for (const sentence of sentencesOf(block).flatMap(cut)) {
      if (part && part.length + sentence.length > MAX_PART_CHARS) {
        parts.push(part.trim());
        part = "";
      }
      part += sentence;
    }
    if (part.trim()) parts.push(part.trim());
  }
  return parts;
};

const SCRIPTS: [RegExp, string][] = [
  [/[\u3040-\u30FF]/g, "ja"],
  [/[\uAC00-\uD7AF]/g, "ko"],
  [/[\u4E00-\u9FFF]/g, "zh"],
  [/[\u0400-\u04FF]/g, "ru"],
  [/[\u0600-\u06FF]/g, "ar"],
  [/[\u0590-\u05FF]/g, "he"],
  [/[\u0900-\u097F]/g, "hi"],
  [/[\u0E00-\u0E7F]/g, "th"],
  [/[\u0370-\u03FF]/g, "el"],
];
const OTHER_SCRIPT = new Set([...SCRIPTS.map(([, lang]) => lang), "uk", "bg"]);

/** The language to read in: by its letters, else the reader's own. */
export const speechLanguage = (text: string, own: string) => {
  const mine = own.split("-")[0].toLowerCase();
  const letters = text.match(/\p{L}/gu)?.length ?? 0;
  for (const [script, language] of SCRIPTS) {
    // Japanese is mostly Chinese characters with some of its own between.
    const share = language === "ja" ? 0.1 : 0.3;
    if ((text.match(script)?.length ?? 0) <= letters * share) continue;
    // Ukrainian and Bulgarian use the same letters as Russian.
    return language === "ru" && (mine === "uk" || mine === "bg")
      ? own
      : language === mine
        ? own
        : language;
  }
  return OTHER_SCRIPT.has(mine) ? "en" : own;
};

type Voice = Pick<
  SpeechSynthesisVoice,
  "name" | "lang" | "localService" | "default"
>;

/** macOS lists its joke voices with the others. */
const NOVELTY =
  /^(?:Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Good News|Jester|Organ|Superstar|Trinoids|Whisper|Wobble|Zarvox|Fred|Junior|Ralph|Kathy)\b/;

/** Voices that speak in the browser: the others send the text to a server. */
export const localVoices = <T extends Voice>(voices: readonly T[]) =>
  voices.filter((voice) => voice.localService);

export const pickVoice = <T extends Voice>(
  voices: readonly T[],
  language: string,
): T | null => {
  const usable = localVoices(voices);
  const tag = (voice: T) => voice.lang.replace("_", "-").toLowerCase();
  const wanted = language.toLowerCase();
  const base = wanted.split("-")[0];
  const speaks = usable.filter((voice) => tag(voice).split("-")[0] === base);
  const good = speaks.filter((voice) => !NOVELTY.test(voice.name));
  return (
    good.find((voice) => voice.default) ??
    good.find((voice) => tag(voice) === wanted) ??
    good[0] ??
    speaks[0] ??
    usable.find((voice) => voice.default) ??
    usable[0] ??
    null
  );
};
