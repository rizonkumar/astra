import { streamText } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";

import { busiestProject } from "../../src/features/mcp/lib/cap";

import {
  MAX_AGENT_TOOLS,
  MAX_MCP_TOOLS,
  mcpToolName,
  slugifyMcpName,
} from "../../convex/lib/mcp";
import {
  buildMcpRunTools,
  formatMcpResult,
  mcpToolBudget,
  summarizeArgs,
  toMcpToolSet,
  toObjectSchema,
  type ListedMcpTool,
  type McpServerForRun,
} from "../../src/features/mcp/lib/toolset";

const server = (fields: Partial<McpServerForRun> = {}): McpServerForRun => ({
  serverId: "srv_1",
  name: "Test",
  askBeforeRunning: true,
  disabledTools: [],
  ...fields,
});

const ECHO: ListedMcpTool = {
  name: "echo",
  description: "Returns the text you send.",
  inputSchema: {
    type: "object",
    properties: { text: { type: "string" } },
    required: ["text"],
  },
  annotations: { readOnlyHint: true },
};

const ADD_NOTE: ListedMcpTool = {
  name: "add_note",
  description: "Saves a note.",
  inputSchema: { type: "object", properties: { note: { type: "string" } } },
  annotations: { readOnlyHint: false },
};

describe("mcpToolName", () => {
  it("prefixes the server slug and keeps provider-safe characters", () => {
    expect(mcpToolName("Test", "echo")).toBe("mcp_test_echo");
    expect(mcpToolName("My Docs!", "get.page")).toBe("mcp_my_docs_get_page");
    expect(slugifyMcpName("***")).toBe("server");
  });

  it("stays within 64 characters", () => {
    expect(mcpToolName("server", "x".repeat(100))).toHaveLength(64);
  });
});

describe("buildMcpRunTools", () => {
  it("names, describes and flags each tool", () => {
    const { tools, dropped } = buildMcpRunTools(
      [{ server: server(), tools: [ECHO, ADD_NOTE] }],
      { budget: 10 },
    );
    expect(dropped).toBe(0);
    expect(tools.map((tool) => tool.name)).toEqual([
      "mcp_test_echo",
      "mcp_test_add_note",
    ]);
    expect(tools[0]).toMatchObject({
      tool: "echo",
      description: "Returns the text you send.",
      readOnly: true,
      needsApproval: false,
    });
    // Not marked read-only, and the server asks before running.
    expect(tools[1]).toMatchObject({ readOnly: false, needsApproval: true });
  });

  it("never asks when the server's approval is off", () => {
    const { tools } = buildMcpRunTools(
      [{ server: server({ askBeforeRunning: false }), tools: [ADD_NOTE] }],
      { budget: 10 },
    );
    expect(tools[0].needsApproval).toBe(false);
  });

  it("leaves out tools the user turned off", () => {
    const { tools } = buildMcpRunTools(
      [
        {
          server: server({ disabledTools: ["echo"] }),
          tools: [ECHO, ADD_NOTE],
        },
      ],
      { budget: 10 },
    );
    expect(tools.map((tool) => tool.tool)).toEqual(["add_note"]);
  });

  it("keeps only read-only tools in read-only modes", () => {
    const { tools } = buildMcpRunTools(
      [{ server: server(), tools: [ECHO, ADD_NOTE] }],
      { budget: 10, readOnlyOnly: true },
    );
    expect(tools.map((tool) => tool.tool)).toEqual(["echo"]);
  });

  it("caps the tools and counts what it dropped", () => {
    const many = Array.from({ length: 5 }, (_, i) => ({
      ...ECHO,
      name: `tool_${i}`,
    }));
    const { tools, dropped } = buildMcpRunTools(
      [
        { server: server(), tools: many },
        { server: server({ serverId: "srv_2", name: "Other" }), tools: [ECHO] },
      ],
      { budget: 4 },
    );
    expect(tools).toHaveLength(4);
    expect(dropped).toBe(2);
  });

  it("skips names that clash with a built-in tool", () => {
    const { tools } = buildMcpRunTools([{ server: server(), tools: [ECHO] }], {
      budget: 10,
      reserved: ["mcp_test_echo"],
    });
    expect(tools).toEqual([]);
  });

  it("budgets so built-in and MCP tools stay under the cap", () => {
    expect(mcpToolBudget(14)).toBe(
      Math.min(MAX_MCP_TOOLS, MAX_AGENT_TOOLS - 14),
    );
    expect(mcpToolBudget(MAX_AGENT_TOOLS + 5)).toBe(0);
  });
});

describe("toObjectSchema", () => {
  it("gives tools without an object schema an empty one", () => {
    expect(toObjectSchema(undefined)).toEqual({
      type: "object",
      properties: {},
    });
    expect(toObjectSchema({ type: "object" })).toEqual({
      type: "object",
      properties: {},
    });
  });
});

describe("summarizeArgs", () => {
  it("lists keys and values on one short line", () => {
    expect(summarizeArgs({ text: "hi", count: 2 })).toBe(
      'text: "hi", count: 2',
    );
    expect(summarizeArgs({ text: "x".repeat(200) }).length).toBeLessThanOrEqual(
      80,
    );
    expect(summarizeArgs(undefined)).toBe("");
  });
});

describe("formatMcpResult", () => {
  it("joins text and marks errors", () => {
    expect(
      formatMcpResult({
        content: [
          { type: "text", text: "one" },
          { type: "image", mimeType: "image/png", data: "…" },
        ],
      }),
    ).toEqual({ text: "one\n[image image/png]", isError: false });
    expect(
      formatMcpResult({
        content: [{ type: "text", text: "bad" }],
        isError: true,
      }).isError,
    ).toBe(true);
  });

  it("falls back to structured content", () => {
    expect(
      formatMcpResult({ content: [], structuredContent: { a: 1 } }).text,
    ).toBe('{\n  "a": 1\n}');
    expect(formatMcpResult({}).text).toBe("(no output)");
  });
});

describe("MCP tools in a model call", () => {
  it("passes names, descriptions and schemas, and reads the model's call back", async () => {
    const { tools } = buildMcpRunTools(
      [{ server: server(), tools: [ECHO, ADD_NOTE] }],
      { budget: 10 },
    );
    const model = new MockLanguageModelV4({
      doStream: async () => ({
        stream: new ReadableStream({
          start(controller) {
            for (const chunk of [
              {
                type: "tool-call" as const,
                toolCallId: "call_1",
                toolName: "mcp_test_echo",
                input: JSON.stringify({ text: "hello" }),
              },
              {
                type: "finish" as const,
                finishReason: {
                  unified: "tool-calls" as const,
                  raw: undefined,
                },
                usage: {
                  inputTokens: {
                    total: 10,
                    noCache: 10,
                    cacheRead: undefined,
                    cacheWrite: undefined,
                  },
                  outputTokens: {
                    total: 5,
                    text: 5,
                    reasoning: undefined,
                  },
                },
              },
            ]) {
              controller.enqueue(chunk);
            }
            controller.close();
          },
        }),
      }),
    });

    const result = streamText({
      model,
      messages: [{ role: "user", content: "Echo hello" }],
      tools: toMcpToolSet(tools),
    });
    const calls = await result.toolCalls;

    const sent = model.doStreamCalls[0].tools ?? [];
    expect(sent.map((tool) => tool.name)).toEqual([
      "mcp_test_echo",
      "mcp_test_add_note",
    ]);
    expect(sent[0]).toMatchObject({
      description: "Returns the text you send.",
      inputSchema: { properties: { text: { type: "string" } } },
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      toolName: "mcp_test_echo",
      input: { text: "hello" },
    });
  });
});

describe("busiestProject", () => {
  const server = (
    tools: number,
    scope: "all" | "projects",
    projectIds: string[] = [],
    enabled = true,
  ) => ({ tools, scope, projectIds, enabled });
  const count = (s: { tools: number }) => s.tools;

  it("counts servers for all projects once, not per project", () => {
    expect(
      busiestProject([server(10, "all"), server(10, "all")], count, ["a", "b"]),
    ).toEqual({ count: 20, projectId: null });
  });

  it("does not add up servers limited to different projects", () => {
    const servers = [
      server(5, "all"),
      server(20, "projects", ["a"]),
      server(15, "projects", ["b"]),
    ];
    expect(busiestProject(servers, count, ["a", "b"])).toEqual({
      count: 25,
      projectId: "a",
    });
  });

  it("skips disabled servers", () => {
    const servers = [
      server(30, "all", [], false),
      server(3, "projects", ["a"]),
    ];
    expect(busiestProject(servers, count, ["a"])).toEqual({
      count: 3,
      projectId: "a",
    });
  });
});
