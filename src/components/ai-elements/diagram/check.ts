/**
 * What is known about a Mermaid diagram from its text, before anything is
 * drawn. The text is untrusted: a model or someone else wrote it.
 *
 * Mermaid draws into the page before the result becomes an image, and a
 * picture or a CSS `url()` in there would load from another site at that
 * moment. A diagram that asks for one is never handed to it.
 */

export const MAX_DIAGRAM_CHARS = 20_000;
export const MAX_DIAGRAM_LINES = 500;

export type Refusal = "size" | "outside";

const FRONT_MATTER = /^\s*---\n([\s\S]*?)\n\s*---\s*(?:\n|$)/;

/** HTML and SVG elements that load something, run, or hold styles. */
const LOADING_TAG =
  /<\s*\/?\s*(?:img|image|feimage|picture|source|video|audio|track|iframe|frame|frameset|object|embed|applet|link|style|script|base|meta|input|button|form|portal|body|table|thead|tbody|tfoot|tr|td|th|svg|use|animate\w*|set|math|foreignobject|template)(?=[\s/>]|$)/i;
const STYLE_ATTRIBUTE = /<[^<>]*\sstyle\s*=/i;

/** `url(` with an address in it; a node may well be called `url(Address)`. */
const CSS_ADDRESS = /url\(\s*[^)]*[/:\\]/i;

/** Statements whose text ends up as CSS. */
const STYLE_STATEMENT =
  /^\s*(?:style|classdef|linkstyle|cssclass|themecss|update\w*style)\b/i;
const CSS_LOAD = /\\|url\s*\(|image-set\s*\(|src\s*\(|@import/i;

/** A sequence diagram's `properties A: {"icon": "https://…"}`. */
const ACTOR_PROPERTIES = /^\s*(?:properties|details)\b/i;

/** `A@{ img: "https://…" }`, whichever way YAML lets the key be written. */
const IMAGE_SHAPE = /\bimg\b["']?\s*:|\\/i;

const NAMED: Record<string, string> = {
  lt: "<",
  colon: ":",
  sol: "/",
  lpar: "(",
  bsol: "\\",
};

/** The text as Mermaid or the browser reads it: "&#60;", "#lt;" → "<". */
const decode = (text: string) =>
  text
    .replace(/[&#](lt|colon|sol|lpar|bsol);/gi, (_, name: string) => {
      return NAMED[name.toLowerCase()];
    })
    .replace(
      /(?:&#|#)(?:x([\da-f]{1,6})|(\d{1,7}));/gi,
      (whole, hex?: string, decimal?: string) => {
        const point = hex ? parseInt(hex, 16) : Number(decimal);
        return point > 0 && point <= 0x10ffff
          ? String.fromCodePoint(point)
          : whole;
      },
    );

/**
 * Settings inside the text: front matter and `%%{init: …}%%`. An escape could
 * hide a word there. Mermaid cuts the latter out before it reads the rest, so
 * one in the middle of a word would join its two halves.
 */
const hidesSettings = (code: string) =>
  /\S%%\{/.test(code) ||
  [
    FRONT_MATTER.exec(code)?.[0] ?? "",
    ...(code.match(/%%\{[\s\S]*?(?:\}%%|$)/g) ?? []),
  ].some((settings) => settings.includes("\\"));

/** Why a diagram isn't drawn, or null when it can be. */
export const refusal = (code: string): Refusal | null => {
  if (
    code.length > MAX_DIAGRAM_CHARS ||
    code.split("\n").length > MAX_DIAGRAM_LINES
  ) {
    return "size";
  }
  const plain = code.replace(/\r\n?/g, "\n");
  const text = decode(plain);
  const sequence = /sequenceDiagram/i.test(text);
  if (
    hidesSettings(plain) ||
    LOADING_TAG.test(text) ||
    STYLE_ATTRIBUTE.test(text) ||
    CSS_ADDRESS.test(text) ||
    (text.includes("@{") && IMAGE_SHAPE.test(text))
  ) {
    return "outside";
  }
  const statements = text.split(/[;\n]/);
  return statements.some(
    (statement) =>
      (sequence && ACTOR_PROPERTIES.test(statement)) ||
      (STYLE_STATEMENT.test(statement) && CSS_LOAD.test(statement)),
  )
    ? "outside"
    : null;
};

const KINDS: [RegExp, string][] = [
  [/^(?:graph|flowchart)/, "Flowchart"],
  [/^swimlane/, "Swimlane diagram"],
  [/^sequenceDiagram/, "Sequence diagram"],
  [/^classDiagram/, "Class diagram"],
  [/^stateDiagram/, "State diagram"],
  [/^erDiagram/, "Entity relationship diagram"],
  [/^gantt/, "Gantt chart"],
  [/^pie/, "Pie chart"],
  [/^gitGraph/, "Git graph"],
  [/^mindmap/, "Mind map"],
  [/^timeline/, "Timeline"],
  [/^journey/, "User journey"],
  [/^quadrantChart/, "Quadrant chart"],
  [/^xychart/, "Chart"],
  [/^sankey/, "Sankey diagram"],
  [/^requirementDiagram/, "Requirement diagram"],
  [/^C4/, "C4 diagram"],
  [/^architecture/, "Architecture diagram"],
  [/^kanban/, "Kanban board"],
  [/^block/, "Block diagram"],
  [/^packet/, "Packet diagram"],
];

/** What kind of diagram it is, and its own title if it has one. */
export const describeDiagram = (code: string) => {
  const front = FRONT_MATTER.exec(code);
  const body = front ? code.slice(front[0].length) : code;
  const first = body
    .replace(/%%\{[\s\S]*?\}%%/g, "")
    .split("\n")
    .map((line) => line.trim())
    .find((line) => line && !line.startsWith("%%"));
  const kind =
    KINDS.find(([pattern]) => pattern.test(first ?? ""))?.[1] ?? "Diagram";
  const title = (
    /^[ \t]*accTitle[ \t]*:[ \t]*(.+)$/m.exec(body)?.[1] ??
    /^title[ \t]*:[ \t]*(.+)$/m.exec(front?.[1] ?? "")?.[1]
  )
    ?.trim()
    .replace(/^(["'])(.*)\1$/, "$2");
  const description = /^[ \t]*accDescr[ \t]*:[ \t]*(.+)$/m
    .exec(body)?.[1]
    ?.trim();
  return { kind, title: title || null, description: description || null };
};
