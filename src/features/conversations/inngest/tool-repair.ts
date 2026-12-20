import "server-only";

import type { JSONSchema7, ToolCallRepairFunction, ToolSet } from "ai";

/**
 * Small local models (Ollama) often call tools almost right: an array sent
 * as a JSON string (`"paths": "[\"a.ts\"]"`), a Python-style list
 * (`"['a.ts']"`), a single path where a list is expected, or `null` for an
 * optional field. These helpers coerce such input to the tool's JSON schema
 * so the call runs instead of failing validation, and turn tool calls a
 * model wrote as plain text into real ones.
 */

type Schema = JSONSchema7 | boolean | undefined;

const asObject = (schema: Schema): JSONSchema7 | undefined =>
  typeof schema === "object" ? schema : undefined;

const typesOf = (schema: JSONSchema7) =>
  Array.isArray(schema.type) ? schema.type : schema.type ? [schema.type] : [];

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

/** Coerces `value` towards `schema`; returns it unchanged when nothing fits. */
export const coerceToSchema = (value: unknown, rawSchema: Schema): unknown => {
  const schema = asObject(rawSchema);
  if (!schema) return value;

  const variants = [...(schema.anyOf ?? []), ...(schema.oneOf ?? [])];
  if (variants.length > 0 && typesOf(schema).length === 0) {
    const nonNull = variants.filter(
      (variant) => asObject(variant)?.type !== "null",
    );
    return nonNull.length === 1 ? coerceToSchema(value, nonNull[0]) : value;
  }

  const types = typesOf(schema);
  const wants = (type: string) => types.includes(type as never);

  if (typeof value === "string" && !wants("string")) {
    const trimmed = value.trim();
    if (wants("array") || wants("object")) {
      const parsed = /^[[{]/.test(trimmed)
        ? parseLooseJson(trimmed)
        : undefined;
      if (parsed !== undefined) return coerceToSchema(parsed, schema);
      // A lone item where a list is expected, e.g. "paths": "src/App.tsx".
      if (wants("array") && trimmed) {
        return coerceToSchema([trimmed], schema);
      }
    }
    if ((wants("number") || wants("integer")) && trimmed !== "") {
      const number = Number(trimmed);
      if (Number.isFinite(number)) return number;
    }
    if (wants("boolean") && /^(true|false)$/i.test(trimmed)) {
      return trimmed.toLowerCase() === "true";
    }
    // A bare string where an object is expected, e.g. a plan step "Add a
    // button" for { title, status }: fill the first string field and give
    // required enum fields their first value.
    if (wants("object") && trimmed && schema.properties) {
      const entries = Object.entries(schema.properties).map(
        ([key, property]) => [key, asObject(property)] as const,
      );
      const textField = entries.find(
        ([, property]) => property?.type === "string" && !property.enum,
      )?.[0];
      if (textField) {
        const required = new Set(schema.required ?? []);
        return Object.fromEntries([
          [textField, trimmed],
          ...entries.flatMap(([key, property]) =>
            key !== textField && required.has(key) && property?.enum?.length
              ? [[key, property.enum[0]]]
              : [],
          ),
        ]);
      }
    }
    return value;
  }

  if (Array.isArray(value) && wants("array")) {
    const items = Array.isArray(schema.items) ? undefined : schema.items;
    return value.map((item) => coerceToSchema(item, items));
  }

  if (value && typeof value === "object" && !Array.isArray(value)) {
    if (!wants("object") && types.length > 0) return value;
    const properties = schema.properties ?? {};
    const required = new Set(schema.required ?? []);
    const result: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      // Optional fields sent as null mean "not given".
      if (item === null && !required.has(key)) continue;
      result[key] = coerceToSchema(item, properties[key]);
    }
    return result;
  }

  return value;
};

/**
 * `repairToolCall` for `streamText`: fixes a wrongly cased tool name and
 * input that is almost right (see `coerceToSchema`). Returns null when it
 * can't help, so the SDK reports the original error to the model.
 */
export const repairToolCall: ToolCallRepairFunction<ToolSet> = async ({
  toolCall,
  tools,
  inputSchema,
}) => {
  const toolName =
    toolCall.toolName in tools
      ? toolCall.toolName
      : Object.keys(tools).find(
          (name) => name.toLowerCase() === toolCall.toolName.toLowerCase(),
        );
  if (!toolName) return null;

  const raw = toolCall.input.trim() ? parseLooseJson(toolCall.input) : {};
  if (raw === undefined) return null;
  const input = JSON.stringify(
    coerceToSchema(raw, await inputSchema({ toolName })),
  );
  if (toolName === toolCall.toolName && input === toolCall.input) return null;
  return { ...toolCall, toolName, input };
};

export interface TextToolCall {
  toolName: string;
  input: unknown;
  /** Where the call sits in the text, to cut it out of the reply. */
  start: number;
  end: number;
}

/** The balanced `{…}` starting at `start`, ignoring braces inside strings. */
const balancedObject = (text: string, start: number) => {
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
 * Tool calls a model wrote into its reply as JSON instead of calling the tool,
 * e.g. `{"name": "readFiles", "parameters": {"paths": [...]}}`. Only names of
 * tools offered in this turn count.
 */
export const findTextToolCalls = (
  text: string,
  toolNames: string[],
): TextToolCall[] => {
  const byLowerName = new Map(
    toolNames.map((name) => [name.toLowerCase(), name]),
  );
  const calls: TextToolCall[] = [];
  let from = 0;
  while (from < text.length) {
    const start = text.indexOf("{", from);
    if (start === -1) break;
    const candidate = balancedObject(text, start);
    if (!candidate) break;
    const parsed = parseLooseJson(candidate) as
      { name?: unknown; parameters?: unknown; arguments?: unknown } | undefined;
    const name =
      parsed && typeof parsed.name === "string"
        ? byLowerName.get(parsed.name.toLowerCase())
        : undefined;
    if (name) {
      const args = parsed?.parameters ?? parsed?.arguments ?? {};
      calls.push({
        toolName: name,
        input: typeof args === "string" ? (parseLooseJson(args) ?? {}) : args,
        start,
        end: start + candidate.length,
      });
      from = start + candidate.length;
    } else {
      from = start + 1;
    }
  }
  return calls;
};

/** The reply text with the text tool calls (and any code fences around them) cut out. */
export const stripTextToolCalls = (text: string, calls: TextToolCall[]) => {
  let result = text;
  for (const call of [...calls].sort((a, b) => b.start - a.start)) {
    result = result.slice(0, call.start) + result.slice(call.end);
  }
  return result.replace(/```(?:json)?\s*```/g, "").trim();
};
