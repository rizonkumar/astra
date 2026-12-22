import { afterEach, describe, expect, it, vi } from "vitest";

const convex = vi.hoisted(() => ({
  query: vi.fn(),
  mutation: vi.fn(),
}));
vi.mock("@/lib/convex-server", () => ({ convex }));

import { callMcpTool, loadMcpTools } from "../../src/features/mcp/server/run";
import { summarizeWorkLog } from "../../src/features/conversations/lib/work-log";
import { MCP_CONNECT_ACTIVITY } from "../../convex/lib/mcp";
import type { Id } from "../../convex/_generated/dataModel";

const ctx = {
  internalKey: "key",
  userId: "user",
  projectId: "p" as Id<"projects">,
  conversationId: "c" as Id<"conversations">,
  messageId: "m" as Id<"messages">,
  runId: "run",
};

afterEach(() => {
  vi.resetAllMocks();
});

describe("loadMcpTools with a server that isn't there", () => {
  it("skips it quietly: no tools, a muted row, and a failed run counted", async () => {
    convex.query.mockResolvedValue([
      {
        _id: "s1",
        name: "Offline",
        url: "http://127.0.0.1:1/mcp",
        transport: "http",
        askBeforeRunning: true,
        disabledTools: [],
      },
    ]);
    convex.mutation.mockImplementation(async (_ref, args) =>
      "fromRun" in args ? { paused: false } : null,
    );

    const tools = await loadMcpTools(ctx, {
      readOnlyOnly: false,
      builtInNames: ["readFiles"],
      localModel: true,
    });

    expect(tools).toEqual([]);
    expect(convex.query.mock.calls[0][1]).toMatchObject({ localModel: true });
    const calls = convex.mutation.mock.calls.map(([, args]) => args);
    expect(calls).toContainEqual(
      expect.objectContaining({ serverId: "s1", fromRun: true }),
    );
    const activity = calls.find((args) => "activity" in args)?.activity;
    expect(activity).toMatchObject({
      tool: MCP_CONNECT_ACTIVITY,
      status: "ok",
      summary: "Skipped MCP server Offline: not reachable",
    });
  });

  it("says when the server was paused", async () => {
    convex.query.mockResolvedValue([
      {
        _id: "s1",
        name: "Offline",
        url: "http://127.0.0.1:1/mcp",
        transport: "http",
        askBeforeRunning: true,
        disabledTools: [],
      },
    ]);
    convex.mutation.mockImplementation(async (_ref, args) =>
      "fromRun" in args ? { paused: true } : null,
    );
    await loadMcpTools(ctx, {
      readOnlyOnly: false,
      builtInNames: [],
      localModel: false,
    });
    const activity = convex.mutation.mock.calls
      .map(([, args]) => args)
      .find((args) => "activity" in args)?.activity;
    expect(activity.mcp.result).toMatch(/Paused after 3 runs/);
  });
});

describe("summarizeWorkLog with a skipped server", () => {
  const skipped = (status: "ok" | "error") => ({
    tool: MCP_CONNECT_ACTIVITY,
    summary: "Skipped MCP server Offline: not reachable",
    status,
    mcp: {
      server: "Offline",
      tool: "connect",
      args: "",
      result: "Couldn't reach the server.",
    },
  });
  const echo = {
    tool: "mcp_notes_echo",
    summary: "echo",
    status: "ok" as const,
    mcp: { server: "Notes", tool: "echo", args: "", result: "hi" },
  };

  it("counts it apart from calls and never as a failure", () => {
    expect(summarizeWorkLog([skipped("ok"), echo] as never)).toBe(
      "Skipped 1 MCP server · Called 1 MCP tool",
    );
    // Older runs logged it as an error.
    expect(summarizeWorkLog([skipped("error")] as never)).toBe(
      "Skipped 1 MCP server",
    );
  });
});

it("doesn't call a tool once the run was stopped", async () => {
  convex.mutation.mockResolvedValue(false);
  const output = await callMcpTool(
    ctx,
    { name: "mcp_x_send", serverId: "s1" } as Parameters<typeof callMcpTool>[1],
    {},
  );
  expect(output).toBe("Error: the run was stopped.");
  expect(convex.query).not.toHaveBeenCalled();
});
