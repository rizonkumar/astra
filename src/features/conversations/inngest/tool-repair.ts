import "server-only";

import type { JSONSchema7, ToolCallRepairFunction, ToolSet } from "ai";

import {
  balancedObject,
  isToolCallShape,
  parseLooseJson,
} from "../lib/reply-text";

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

/**
 * Tool names small models invent for tools Flint has, e.g. llama3.2 calls
 * "createPlan" for the plan checklist. Each maps to the first listed tool
 * offered in the turn.
 */
const TOOL_ALIASES: Record<string, string[]> = {
  createplan: ["updatePlan", "proposePlan"],
  setplan: ["updatePlan", "proposePlan"],
  makeplan: ["updatePlan", "proposePlan"],
  plan: ["updatePlan", "proposePlan"],
  updateplan: ["updatePlan", "proposePlan"],
  proposeplan: ["proposePlan", "updatePlan"],
};

/** The offered tool a model meant by `name` (any case, or a known alias). */
export const resolveToolName = (name: string, toolNames: string[]) => {
  if (toolNames.includes(name)) return name;
  const lower = name.toLowerCase();
  return (
    toolNames.find((tool) => tool.toLowerCase() === lower) ??
    TOOL_ALIASES[lower]?.find((tool) => toolNames.includes(tool))
  );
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

  // Over-long text and lists are cut to fit rather than failing the call:
  // a plan title of 140 characters or a ninth step isn't worth a retry.
  if (typeof value === "string" && wants("string")) {
    return schema.maxLength !== undefined && value.length > schema.maxLength
      ? value.slice(0, schema.maxLength)
      : value;
  }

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
    const kept =
      schema.maxItems !== undefined ? value.slice(0, schema.maxItems) : value;
    return kept.map((item) => coerceToSchema(item, items));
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
 * `repairToolCall` for `streamText`: fixes a wrongly cased or aliased tool name and
 * input that is almost right (see `coerceToSchema`). Returns null when it
 * can't help, so the SDK reports the original error to the model.
 */
export const repairToolCall: ToolCallRepairFunction<ToolSet> = async ({
  toolCall,
  tools,
  inputSchema,
}) => {
  const toolName = resolveToolName(toolCall.toolName, Object.keys(tools));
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

/**
 * Tool calls a model wrote into its reply as JSON instead of calling the tool,
 * e.g. `{"name": "readFiles", "parameters": {"paths": [...]}}`. Only names of
 * tools offered in this turn count, unless `includeUnknown`.
 */
export const findTextToolCalls = (
  text: string,
  toolNames: string[],
  /** Also return calls to tools that don't exist, under the name given. */
  includeUnknown = false,
): TextToolCall[] => {
  const calls: TextToolCall[] = [];
  let from = 0;
  while (from < text.length) {
    const start = text.indexOf("{", from);
    if (start === -1) break;
    const candidate = balancedObject(text, start);
    if (!candidate) break;
    const parsed = parseLooseJson(candidate) as
      { name?: unknown; parameters?: unknown; arguments?: unknown } | undefined;
    const given =
      parsed && typeof parsed.name === "string" && parsed.name.trim()
        ? parsed.name.trim()
        : undefined;
    const name = given
      ? (resolveToolName(given, toolNames) ??
        (includeUnknown && isToolCallShape(parsed) ? given : undefined))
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
