/**
 * Reading what a model wrote as text: loose JSON, tool calls written out as
 * JSON instead of called, and the clean-up that keeps them out of the reply.
 * Shared by the agent loop and the chat, which also cleans replies saved
 * before the agent did.
 */

import { isLocalModelRef } from "./run-profile";

/** Python-ish literals ('a', True, None) → JSON. Good enough for tool args. */
const pythonToJson = (text: string) =>
  text
    .replace(
      /'((?:[^'\\]|\\.)*)'/g,
      (_, inner: string) =>
        `"${inner.replace(/\\'/g, "'").replace(/"/g, '\\"')}"`,
    )
    .replace(/\bTrue\b/g, "true")
    .replace(/\bFalse\b/g, "false")
    .replace(/\bNone\b/g, "null");

/** JSON.parse that also accepts Python-style quoting; undefined when neither parses. */
export const parseLooseJson = (text: string): unknown => {
  for (const candidate of [text, pythonToJson(text)]) {
    try {
      return JSON.parse(candidate);
    } catch {
      // try the next form
    }
  }
  return undefined;
};

/** The balanced `{…}` starting at `start`, ignoring braces inside strings. */
export const balancedObject = (text: string, start: number) => {
  let depth = 0;
  let quote: string | null = null;
  for (let i = start; i < text.length; i++) {
    const char = text[i];
    if (quote) {
      if (char === "\\") i++;
      else if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'") quote = char;
    else if (char === "{") depth++;
    else if (char === "}" && --depth === 0) return text.slice(start, i + 1);
  }
  return null;
};

/**
 * The call inside OpenAI's wrapper, `{"type": "function", "function": {"name":
 * …, "parameters": …}}`, which small models sometimes write as text.
 */
export const unwrapFunctionCall = (value: unknown): unknown => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const record = value as Record<string, unknown>;
  const inner = record.function;
  return inner && typeof inner === "object" && !Array.isArray(inner)
    ? inner
    : value;
};

/** `{"name": "…", "parameters": …}`: a tool call written as text, any name. */
export const isToolCallShape = (raw: unknown) => {
  const value = unwrapFunctionCall(raw);
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.name === "string" &&
    ("parameters" in record || "arguments" in record)
  );
};

/** Spans of every tool-call-shaped JSON object in `text`, known tool or not. */
const toolCallSpans = (text: string) => {
  const spans: { start: number; end: number }[] = [];
  let from = 0;
  while (from < text.length) {
    const start = text.indexOf("{", from);
    if (start === -1) break;
    const candidate = balancedObject(text, start);
    if (!candidate) break;
    if (isToolCallShape(parseLooseJson(candidate))) {
      spans.push({ start, end: start + candidate.length });
      from = start + candidate.length;
    } else {
      from = start + 1;
    }
  }
  return spans;
};

/** A tool error the model copied into its reply, e.g. a zod validation dump. */
const ECHOED_TOOL_ERROR =
  /^\s*(?:Error: (?:invalid input for|unknown tool|"\w+" is not available)|✖ |→ at |A valid call looks like:|Tools you can call:|This message is for you, not the user)/;

/**
 * What's left of a tool call a model botched as text: one unbroken run of
 * JSON closing punctuation, e.g. `md"}]"}}` or `"}]}`.
 */
const JSON_DEBRIS = /^\s*[^\s]{0,40}["'][\]}]+["']?[\]}]+[,;]?\s*$/;

/** Flint's own tool names, which never belong in a reply's prose. */
const TOOL_NAMES =
  "listFiles|readFiles|searchFiles|searchByMeaning|createFiles|updateFile|createFolder|renameFile|deleteFiles|updateRules|offerRule|updatePlan|proposePlan|runCommand|checkCode|viewPreview|askUser|searchWeb|scrapeUrls|npmVersions|describeDatabase|queryDatabase|changeDatabase|runHelper|saveFigmaImages";

/**
 * A sentence about tool internals: a tool's input ("the readFiles tool
 * expects an array", "you provided a single path", "please provide an array
 * of paths"), a tool that doesn't exist ("use the readBinaryFile tool"), or the
 * model talking about the user in the third person ("Since the user asked…",
 * "Here's the corrected response"). The user never needs these.
 */
const TOOL_TALK = [
  // A named Flint tool and how it is called.
  new RegExp(
    `\\b(?:${TOOL_NAMES})\\b[^.!?\\n]*\\b(?:expect|expects|expecting|requires?|accepts?|parameter|parameters|argument|arguments|input|array|list of|schema|tool call|call it|calling)\\b`,
    "i",
  ),
  new RegExp(
    `\\b(?:expect|expects|expecting|requires?|call|calling|use|using)\\b[^.!?\\n]*\\b(?:${TOOL_NAMES})\\b[^.!?\\n]*\\btool\\b`,
    "i",
  ),
  // Any camelCase "… tool", e.g. a made-up readBinaryFile tool.
  /`?\b[a-z]+[A-Z][A-Za-z]*`?\s+tool\b/,
  // Blaming the user for a tool's input.
  /\byou (?:provided|passed|gave|sent|supplied) (?:a |an |the )?(?:single |wrong |invalid )?(?:path|paths|string|array|argument|input|parameter)/i,
  /\bprovid(?:e|ing) (?:an? )?(?:array|list) of (?:paths|files|file paths)/i,
  // The model talking to itself about the user.
  /^(?:since|because|as) the user (?:asked|wants|said|requested)\b/i,
  /\bhere(?:'s| is) (?:the|my) (?:corrected|revised|updated) (?:response|answer|reply)\b/i,
  /\bI should have (?:answered|responded|replied) directly\b/i,
];

/** A code block that is only a tool name, maybe with arguments after it. */
const TOOL_ONLY_BLOCK = new RegExp(`^(?:${TOOL_NAMES})\\b[^\\n]*$`);

/** Splits a paragraph into sentences, keeping their punctuation. */
const sentences = (line: string) =>
  line.match(/[.!?]*[^.!?]+(?:[.!?]+|$)\s*/g) ?? [line];

/**
 * Drops sentences about tool internals (see `TOOL_TALK`) from prose lines;
 * code blocks are left alone.
 */
const stripToolTalk = (text: string) => {
  let inFence = false;
  return text
    .split("\n")
    .map((line) => {
      if (/^\s*```/.test(line)) {
        inFence = !inFence;
        return line;
      }
      if (inFence || !line.trim()) return line;
      const kept = sentences(line).filter(
        (sentence) =>
          !TOOL_TALK.some((pattern) => pattern.test(sentence.trim())),
      );
      if (kept.length === 0) return null;
      return kept.join("").trimEnd();
    })
    .filter((line): line is string => line !== null)
    .join("\n");
};

/** A fenced block, or an unclosed one running to the end. */
const FENCE = /```[\w-]*\n([^]*?)(?:```|$)/g;

/**
 * Drops fences with nothing inside, as a removed tool call leaves. Fences are
 * paired in order, so the closing fence of one block and the opening fence
 * of the next ("```\n\n```") are never taken for an empty pair.
 */
const dropEmptyFences = (text: string) => {
  const lines = text.split("\n");
  const drop = new Set<number>();
  let open = -1;
  lines.forEach((line, index) => {
    if (!/^\s*```/.test(line)) return;
    if (open === -1) {
      open = index;
      return;
    }
    if (lines.slice(open + 1, index).every((inner) => !inner.trim())) {
      for (let i = open; i <= index; i += 1) drop.add(i);
    }
    open = -1;
  });
  return lines.filter((_, index) => !drop.has(index)).join("\n");
};

/** Where a tool call may start: `{"name"`, `{"function"` or `{"type": "function"`. */
const CALL_START = /\{\s*"(?:name|function|type"\s*:\s*"function)"/g;

/**
 * Where an unfinished tool call starts at the end of the text (one whose
 * braces never close: still streaming, or cut off), or -1. A complete
 * object, like a package.json in a code block, is not one.
 */
const unfinishedCallAt = (text: string) => {
  for (const match of text.matchAll(CALL_START)) {
    if (balancedObject(text, match.index) === null) return match.index;
  }
  return -1;
};

/**
 * The reply as the user should see it: tool calls the model wrote as JSON
 * (including ones for tools that don't exist), tool errors it echoed back,
 * and the empty code fences and stray separators they leave behind are cut.
 * An unfinished call at the end (still streaming, or cut off) is hidden too.
 */
export const cleanReplyText = (text: string, streaming = false) => {
  // A code fence (closed or not) that wraps a tool call held the model's
  // call, not code: unwrap it so the prose around the call reads as prose.
  let result = text.replace(FENCE, (block, body: string) =>
    toolCallSpans(body).length > 0
      ? `\n${body}\n`
      : // A block that only names a tool ("listFiles", "updateFile src/a.ts").
        TOOL_ONLY_BLOCK.test(body.trim())
        ? ""
        : block,
  );
  for (const span of toolCallSpans(result).reverse()) {
    result = result.slice(0, span.start) + result.slice(span.end);
  }
  // An unfinished call at the end: still streaming, or cut off (a model
  // that ran out of tokens or got stuck mid-call). Its open fence goes too.
  const partial = unfinishedCallAt(result);
  if (partial !== -1) {
    result = result.slice(0, partial);
    // The fence the call was opened in, now empty.
    if (!streaming) result = result.replace(/\n?```[\w-]*\s*$/, "");
  }
  const kept = stripToolTalk(result)
    .split("\n")
    .filter((line) => !ECHOED_TOOL_ERROR.test(line) && !JSON_DEBRIS.test(line))
    .join("\n")
    .replace(/^[\s;,]+$/gm, "");
  return dropEmptyFences(kept)
    .replace(/\n{3,}/g, "\n\n")
    .trim();
};

/**
 * A saved reply as the user should see it. One that went on with the backup
 * model was cleaned as it was written, each part for the model that wrote it.
 */
export const savedReplyText = (
  reply: { content: string; modelId?: string | null; switched: boolean },
  streaming = false,
) =>
  reply.switched
    ? reply.content.trim()
    : replyTextOf(reply.content, reply.modelId ?? undefined, streaming);

/**
 * A model's reply as the user should see it. Only local models write their
 * tool calls and talk to themselves in the text; from others, JSON that looks
 * like a call is part of the answer. A reply without a model is an old one.
 */
export const replyTextOf = (
  text: string,
  modelRef: string | undefined,
  streaming = false,
) =>
  modelRef && !isLocalModelRef(modelRef)
    ? text.trim()
    : cleanReplyText(text, streaming);
