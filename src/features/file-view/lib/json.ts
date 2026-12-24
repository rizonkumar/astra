/**
 * JSON as a tree that knows where each value is in the text. Comments and
 * trailing commas are fine, as in a tsconfig. The rest is as strict as JSON.
 */
export type JsonKind = "object" | "array" | "string" | "number" | "literal";

export interface JsonNode {
  /** Where it is in the file, as a path of its own: "/a/0". */
  id: string;
  kind: JsonKind;
  /** Its name in an object, its place in a list; null for the whole file. */
  key: string | number | null;
  parent: JsonNode | null;
  /** 0 for the whole file. */
  depth: number;
  /** 1-based line, and the offsets of its key if it has one, else its value. */
  line: number;
  start: number;
  /** Offsets of the value itself. */
  from: number;
  to: number;
  /** A string's text or a value as it is written; empty for the other two. */
  text: string;
  /** The first ones; `count` also has those over the limit. */
  children: JsonNode[];
  count: number;
}

export interface JsonProblem {
  /** 1-based. */
  line: number;
  message: string;
}

export type ParsedJson =
  | { root: JsonNode; nodes: number; isCut: boolean; problem?: undefined }
  | { root: null; problem: JsonProblem | null };

/** More rows than anyone scrolls through; the rest is still checked. */
export const MAX_NODES = 50_000;
/** Deeper than anything written by hand, and safe to walk. */
const MAX_DEPTH = 200;

const NUMBER = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
const WORD = /[\p{L}\p{N}_$.+-]+/uy;
const LITERALS = new Set(["true", "false", "null"]);

class Stop extends Error {
  constructor(readonly at: number) {
    super();
  }
}

/** Ids end up in a path, so a key's own slashes are written as in JSON Pointer. */
const idPart = (key: string) => key.replace(/~/g, "~0").replace(/\//g, "~1");

/** `root` is null for text that isn't JSON, with the reason, or that is empty. */
export const parseJson = (text: string, maxNodes = MAX_NODES): ParsedJson => {
  let at = text.startsWith("\uFEFF") ? 1 : 0;
  let nodes = 0;
  let isCut = false;
  let message = "";

  // Lines are counted along the way, as everything is met in order.
  let line = 1;
  let counted = 0;
  const lineAt = (offset: number) => {
    for (; counted < offset; counted++) {
      const char = text[counted];
      if (char === "\n" || (char === "\r" && text[counted + 1] !== "\n")) {
        line++;
      }
    }
    return line;
  };
  const stop = (reason: string, offset = at): never => {
    message = reason;
    throw new Stop(offset);
  };

  /** Goes over blanks and comments. */
  const skip = () => {
    for (;;) {
      const char = text[at];
      if (char === " " || char === "\n" || char === "\r" || char === "\t") {
        at++;
      } else if (char === "/" && text[at + 1] === "/") {
        while (at < text.length && text[at] !== "\n" && text[at] !== "\r") at++;
      } else if (char === "/" && text[at + 1] === "*") {
        const end = text.indexOf("*/", at + 2);
        if (end === -1) stop("this comment is never closed");
        at = end + 2;
      } else return;
    }
  };

  const readString = () => {
    const from = at;
    at++;
    let isEscaped = false;
    for (;;) {
      const char = text[at];
      if (char === undefined || char === "\n" || char === "\r") {
        stop("this text has no closing quote", from);
      }
      if (char === '"') break;
      if (char === "\\") {
        isEscaped = true;
        at++;
      }
      at++;
    }
    at++;
    if (!isEscaped) return text.slice(from + 1, at - 1);
    try {
      return JSON.parse(text.slice(from, at).replace(/\t/g, "\\t")) as string;
    } catch {
      return stop("this text has a \\ that means nothing", from);
    }
  };

  /** What stands where something else should, for the message. */
  const found = () => {
    if (at >= text.length) return "the end of the file";
    WORD.lastIndex = at;
    const word =
      WORD.exec(text)?.[0] ?? String.fromCodePoint(text.codePointAt(at)!);
    return word.length > 24 ? `${word.slice(0, 24)}…` : word;
  };

  type Place = Pick<JsonNode, "key" | "parent" | "start" | "line" | "id">;
  /** Adds a value to the one it is in, before what is in itself. */
  const nodeOf = (place: Place, kind: JsonKind): JsonNode => {
    const { parent } = place;
    const node: JsonNode = {
      ...place,
      kind,
      depth: parent ? parent.depth + 1 : 0,
      from: at,
      to: at,
      text: "",
      children: [],
      count: 0,
    };
    if (parent) parent.count++;
    if (nodes < maxNodes) {
      nodes++;
      parent?.children.push(node);
    } else isCut = true;
    return node;
  };

  const readValue = (place: Place): JsonNode => {
    const char = text[at];
    if (char === "{" || char === "[") {
      const node = nodeOf(place, char === "{" ? "object" : "array");
      if (node.depth >= MAX_DEPTH) stop("it is nested too deep to show");
      readInside(node, char === "{" ? "}" : "]");
      node.to = at;
      return node;
    }
    if (char === '"') {
      const node = nodeOf(place, "string");
      node.text = readString();
      node.to = at;
      return node;
    }
    NUMBER.lastIndex = at;
    WORD.lastIndex = at;
    const number = NUMBER.exec(text)?.[0];
    const word = WORD.exec(text)?.[0];
    if (word === undefined || (word !== number && !LITERALS.has(word))) {
      return stop(
        char === "'"
          ? "text needs double quotes"
          : `a value is missing before ${found()}`,
      );
    }
    const node = nodeOf(place, word === number ? "number" : "literal");
    node.text = word;
    at += word.length;
    node.to = at;
    return node;
  };

  const readInside = (parent: JsonNode, end: "}" | "]") => {
    const isObject = end === "}";
    /** How often a name was used: the same one twice is allowed. */
    const names = isObject ? new Map<string, number>() : null;
    at++;
    skip();
    while (text[at] !== end) {
      const start = at;
      const startLine = lineAt(start);
      let key: string | number = parent.count;
      let id = `${parent.id}/${key}`;
      if (names) {
        if (text[at] !== '"') {
          stop(
            at < text.length
              ? `a name in double quotes is missing before ${found()}`
              : `a ${end} is missing`,
          );
        }
        key = readString();
        const times = names.get(key) ?? 0;
        names.set(key, times + 1);
        id = `${parent.id}/${idPart(key)}${times > 0 ? `~${times + 1}` : ""}`;
        skip();
        if (text[at] !== ":") stop(`a : is missing before ${found()}`);
        at++;
        skip();
      } else if (at >= text.length) stop(`a ${end} is missing`);
      readValue({ key, parent, start, line: startLine, id });
      skip();
      if (text[at] === ",") {
        at++;
        skip();
      } else if (text[at] !== end) {
        stop(
          at < text.length
            ? `a , or ${end} is missing before ${found()}`
            : `a ${end} is missing`,
        );
      }
    }
    at++;
  };

  try {
    skip();
    if (at >= text.length) return { root: null, problem: null };
    const root = readValue({
      key: null,
      parent: null,
      start: at,
      line: lineAt(at),
      id: "",
    });
    skip();
    if (at < text.length) stop(`nothing may follow, but there is ${found()}`);
    return { root, nodes, isCut };
  } catch (error) {
    if (!(error instanceof Stop)) throw error;
    return { root: null, problem: { line: lineAt(error.at), message } };
  }
};

export const isBranch = ({ kind }: JsonNode) =>
  kind === "object" || kind === "array";

/** "12 keys", "1 item". */
export const countLabel = ({ kind, count }: JsonNode) => {
  const word = kind === "object" ? "key" : "item";
  return `${count.toLocaleString("en")} ${word}${count === 1 ? "" : "s"}`;
};

/** Where a value is, as code would reach it: `paths["@/*"][0]`. */
export const pathOf = (node: JsonNode): string => {
  if (node.parent === null) return "";
  const before = pathOf(node.parent);
  const { key } = node;
  if (typeof key === "string" && /^[\p{L}_$][\p{L}\p{N}_$]*$/u.test(key)) {
    return before ? `${before}.${key}` : key;
  }
  return `${before}[${JSON.stringify(key)}]`;
};

/** A string's own text; anything else as written, moved to the left edge. */
export const valueToCopy = (node: JsonNode, text: string) => {
  if (!isBranch(node)) return node.text;
  const lineStart =
    Math.max(
      text.lastIndexOf("\n", node.from - 1),
      text.lastIndexOf("\r", node.from - 1),
    ) + 1;
  const indent = /^[ \t]*/.exec(text.slice(lineStart, node.from))?.[0] ?? "";
  return text
    .slice(node.from, node.to)
    .split(/\r\n?|\n/)
    .map((line, index) =>
      index > 0 && line.startsWith(indent) ? line.slice(indent.length) : line,
    )
    .join("\n");
};
