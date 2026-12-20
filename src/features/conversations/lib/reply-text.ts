/**
 * Reading what a model wrote as text: loose JSON, tool calls written out as
 * JSON instead of called, and the clean-up that keeps them out of the reply.
 * Shared by the agent loop and the chat, which also cleans replies saved
 * before the agent did.
 */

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

/** `{"name": "…", "parameters": …}`: a tool call written as text, any name. */
export const isToolCallShape = (value: unknown) => {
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
  /^\s*(?:Error: (?:invalid input for|unknown tool|"\w+" is not available)|✖ |→ at )/;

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

/** An unfinished `{"name": …` at the end of streaming text. */
const PARTIAL_CALL = /\{\s*"(?:name|function)"\s*:[^]*$/;

/**
 * The reply as the user should see it: tool calls the model wrote as JSON
 * (including ones for tools that don't exist), tool errors it echoed back,
 * and the empty code fences and stray separators they leave behind are cut.
 * With `streaming`, an unfinished call at the end is hidden too.
 */
export const cleanReplyText = (text: string, streaming = false) => {
  // A code fence (closed or not) that wraps a tool call held the model's
  // call, not code: unwrap it so the prose around the call reads as prose.
  let result = text.replace(FENCE, (block, body: string) =>
    toolCallSpans(body).length > 0 ? `\n${body}\n` : block,
  );
  for (const span of toolCallSpans(result).reverse()) {
    result = result.slice(0, span.start) + result.slice(span.end);
  }
  if (streaming) result = result.replace(PARTIAL_CALL, "");
  const kept = result
    .split("\n")
    .filter((line) => !ECHOED_TOOL_ERROR.test(line))
    .join("\n")
    .replace(/^[\s;,]+$/gm, "");
  return dropEmptyFences(kept)
    .replace(/\n{3,}/g, "\n\n")
    .trim();
};
