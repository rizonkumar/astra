import type { JSONSchema7 } from "ai";
import { describe, expect, it } from "vitest";

import {
  coerceToSchema,
  cuttableFields,
  findTextToolCalls,
  repairToolCall,
  resolveToolName,
  stripTextToolCalls,
} from "@/features/conversations/inngest/tool-repair";

const readFilesSchema: JSONSchema7 = {
  type: "object",
  properties: {
    paths: { type: "array", items: { type: "string" } },
    limit: { type: "number" },
    recursive: { type: "boolean" },
    note: { type: "string" },
  },
  required: ["paths"],
};

const planSchema: JSONSchema7 = {
  type: "object",
  properties: {
    title: { type: "string", maxLength: 10 },
    steps: {
      type: "array",
      maxItems: 2,
      items: {
        type: "object",
        properties: {
          title: { type: "string" },
          status: { type: "string", enum: ["pending", "in_progress", "done"] },
        },
        required: ["title", "status"],
      },
    },
  },
  required: ["steps"],
};

describe("resolveToolName", () => {
  const tools = ["readFiles", "updatePlan", "writeFile"];

  it("keeps an exact name", () => {
    expect(resolveToolName("readFiles", tools)).toBe("readFiles");
  });

  it("fixes the case", () => {
    expect(resolveToolName("READFILES", tools)).toBe("readFiles");
    expect(resolveToolName("writefile", tools)).toBe("writeFile");
  });

  it("maps known aliases to the first offered tool", () => {
    expect(resolveToolName("createPlan", tools)).toBe("updatePlan");
    expect(resolveToolName("createPlan", ["proposePlan"])).toBe("proposePlan");
    expect(resolveToolName("proposePlan", ["updatePlan"])).toBe("updatePlan");
  });

  it("returns undefined for unknown tools", () => {
    expect(resolveToolName("deleteEverything", tools)).toBeUndefined();
    expect(resolveToolName("createPlan", ["readFiles"])).toBeUndefined();
  });
});

describe("coerceToSchema", () => {
  it("parses a list sent as a JSON string", () => {
    expect(
      coerceToSchema({ paths: '["a.ts", "b.ts"]' }, readFilesSchema),
    ).toEqual({ paths: ["a.ts", "b.ts"] });
  });

  it("parses a Python-style list", () => {
    expect(coerceToSchema({ paths: "['a.ts']" }, readFilesSchema)).toEqual({
      paths: ["a.ts"],
    });
  });

  it("wraps a lone item where a list is expected", () => {
    expect(coerceToSchema({ paths: "src/App.tsx" }, readFilesSchema)).toEqual({
      paths: ["src/App.tsx"],
    });
  });

  it("drops optional fields sent as null but keeps required ones", () => {
    expect(
      coerceToSchema(
        { paths: ["a"], limit: null, note: null },
        readFilesSchema,
      ),
    ).toEqual({ paths: ["a"] });
    expect(coerceToSchema({ paths: null }, readFilesSchema)).toEqual({
      paths: null,
    });
  });

  it("turns numeric and boolean strings into values", () => {
    expect(
      coerceToSchema(
        { paths: [], limit: " 5 ", recursive: "TRUE" },
        readFilesSchema,
      ),
    ).toEqual({ paths: [], limit: 5, recursive: true });
    expect(
      coerceToSchema({ paths: [], limit: "lots" }, readFilesSchema),
    ).toEqual({ paths: [], limit: "lots" });
  });

  it("turns plan steps sent as strings into step objects", () => {
    expect(coerceToSchema({ steps: ["Add a button"] }, planSchema)).toEqual({
      steps: [{ title: "Add a button", status: "pending" }],
    });
  });

  it("parses a whole plan sent as one string", () => {
    expect(
      coerceToSchema(
        { steps: '[{"title": "One", "status": "done"}]' },
        planSchema,
      ),
    ).toEqual({ steps: [{ title: "One", status: "done" }] });
  });

  it("makes no choice for the model other than a pending step", () => {
    const schema: JSONSchema7 = {
      type: "object",
      properties: {
        path: { type: "string" },
        change: { type: "string", enum: ["create", "edit"] },
      },
      required: ["path", "change"],
    };
    expect(coerceToSchema("a.ts", schema)).toEqual({ path: "a.ts" });
  });

  it("leaves over-long values that aren't only shown for validation", () => {
    const input = { title: "A very long plan title", steps: [] };
    expect(coerceToSchema(input, planSchema)).toEqual(input);
  });

  it("truncates over-long strings and lists that are only shown", () => {
    expect(
      coerceToSchema(
        { title: "A very long plan title", steps: ["a", "b", "c"] },
        planSchema,
        cuttableFields("updatePlan"),
      ),
    ).toEqual({
      title: "A very lon",
      steps: [
        { title: "a", status: "pending" },
        { title: "b", status: "pending" },
      ],
    });
  });

  it("follows the single non-null branch of anyOf", () => {
    const schema: JSONSchema7 = {
      anyOf: [{ type: "array", items: { type: "string" } }, { type: "null" }],
    };
    expect(coerceToSchema("['x']", schema)).toEqual(["x"]);
  });

  it("leaves values alone when the schema is missing or nothing fits", () => {
    expect(coerceToSchema({ a: 1 }, undefined)).toEqual({ a: 1 });
    expect(coerceToSchema("text", true)).toBe("text");
    expect(coerceToSchema({ a: 1 }, { type: "string" })).toEqual({ a: 1 });
  });
});

describe("repairToolCall", () => {
  const tools = { readFiles: {}, updatePlan: {} } as never;
  const inputSchema = async () => readFilesSchema;
  const call = (toolName: string, input: string) =>
    ({
      type: "tool-call",
      toolCallId: "call_1",
      toolName,
      input,
    }) as never;
  const repair = (toolName: string, input: string) =>
    repairToolCall({
      toolCall: call(toolName, input),
      tools,
      inputSchema,
      system: undefined,
      messages: [],
      error: new Error("bad") as never,
    } as never);

  it("fixes a wrong-case name and coerces the input", async () => {
    expect(await repair("ReadFiles", '{"paths": "a.ts"}')).toMatchObject({
      toolName: "readFiles",
      input: '{"paths":["a.ts"]}',
    });
  });

  it("returns null for unknown tools, unreadable input or nothing to fix", async () => {
    expect(await repair("nope", "{}")).toBeNull();
    expect(await repair("readFiles", "{not json")).toBeNull();
    expect(await repair("readFiles", '{"paths":["a"]}')).toBeNull();
  });

  it("treats empty input as an empty object", async () => {
    expect(await repair("readfiles", "  ")).toMatchObject({
      toolName: "readFiles",
      input: "{}",
    });
  });
});

describe("findTextToolCalls / stripTextToolCalls", () => {
  const tools = ["readFiles", "updatePlan"];

  it("finds calls to offered tools written as text", () => {
    const text =
      'Sure. {"name": "readfiles", "parameters": {"paths": ["a.ts"]}} and {"name": "createPlan", "arguments": "{\\"steps\\": []}"}';
    const calls = findTextToolCalls(text, tools);
    expect(calls.map((c) => [c.toolName, c.input])).toEqual([
      ["readFiles", { paths: ["a.ts"] }],
      ["updatePlan", { steps: [] }],
    ]);
    expect(stripTextToolCalls(text, calls)).toBe("Sure.  and");
  });

  it("skips unknown tools unless asked", () => {
    const text = '{"name": "ghost", "parameters": {}}';
    expect(findTextToolCalls(text, tools)).toEqual([]);
    expect(findTextToolCalls(text, tools, true)).toMatchObject([
      { toolName: "ghost", input: {}, start: 0, end: text.length },
    ]);
  });

  it("ignores objects that are not tool calls", () => {
    expect(findTextToolCalls('const a = {"b": 1};', tools)).toEqual([]);
  });

  it("removes the empty fence a stripped call leaves", () => {
    const text = 'Here:\n```json\n{"name": "readFiles", "parameters": {}}\n```';
    expect(stripTextToolCalls(text, findTextToolCalls(text, tools))).toBe(
      "Here:",
    );
  });
});
