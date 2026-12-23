import type { MockLanguageModelV4 } from "ai/test";
import { getFunctionName } from "convex/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  MAX_HELPER_STEPS,
  MAX_HELPERS_PER_RUN,
} from "@/features/conversations/lib/helpers";

import { apiError, TRIES, runAgent, sharedModel } from "./agent-run";

/** The agent and its helpers against fake models (see `agent-run.ts`). */
const fake = vi.hoisted(() => ({
  models: {} as Record<string, unknown>,
  settings: {} as Record<string, unknown>,
  parameterCount: 30e9,
  mode: "agent",
  compared: false,
  database: null as unknown,
  budget: vi.fn(),
  meaning: false,
  executeTool: vi.fn(),
  mutation: vi.fn(),
  loadMcpTools: vi.fn(),
  callMcpTool: vi.fn(),
}));

vi.mock("@/lib/convex-server", () => ({
  getInternalKey: () => "key",
  convex: {
    mutation: fake.mutation,
    query: async (ref: Parameters<typeof getFunctionName>[0]) => {
      switch (getFunctionName(ref)) {
        case "system:getConversation":
          return { conversation: {} };
        case "system:getMessage":
          return { message: { mode: fake.mode } };
        case "system:getThreadHistory":
          return {
            summary: null,
            canCompact: false,
            messages: [
              { _id: "1", role: "user", content: "Rebuild the whole app" },
            ],
          };
        case "system:isCompared":
          return fake.compared;
        case "projectDatabases:getForServer":
          return fake.database;
        default:
          return null;
      }
    },
  },
}));
vi.mock("@/lib/ai", async (original) => {
  const actual = await original<typeof import("@/lib/ai")>();
  return {
    ...actual,
    loadServerAiSettings: async () => fake.settings,
    resolveModel: async ({ modelRef }: { modelRef: string }) => {
      const model = fake.models[modelRef];
      if (!model) throw new actual.AiConfigError("Add a key.");
      return {
        model,
        modelRef,
        provider: modelRef.split(":")[0],
        supportsTools: true,
        parameterCount: modelRef.startsWith("ollama:")
          ? fake.parameterCount
          : 0,
      };
    },
  };
});
vi.mock("@/features/code-search/server/search", () => ({
  canSearchByMeaning: async () => fake.meaning,
}));
vi.mock("@/features/usage/server/budget", () => ({ budgetStop: fake.budget }));
vi.mock("@/features/env/server/project-env", () => ({
  loadProjectEnv: async () => ({}),
}));
vi.mock("@/features/conversations/server/context-block", () => ({
  buildContextBlock: async () => ({ text: "", images: [] }),
}));
vi.mock("@/features/conversations/server/project-rules", () => ({
  loadProjectRules: async () => [],
  loadUserRules: async () => "",
}));
vi.mock("@/lib/firecrawl", () => ({
  getFirecrawl: () => ({}),
  searchWeb: async () => [],
  scrapeUrls: async () => [],
}));
vi.mock("@/features/conversations/inngest/wait", () => ({
  wait: async () => {},
}));
vi.mock("@/features/mcp/server/run", async (original) => ({
  ...(await original<typeof import("@/features/mcp/server/run")>()),
  loadMcpTools: fake.loadMcpTools,
  callMcpTool: fake.callMcpTool,
}));
vi.mock("@/features/conversations/inngest/tools", async (original) => ({
  ...(await original<
    typeof import("@/features/conversations/inngest/tools")
  >()),
  executeToolCall: fake.executeTool,
}));

const { processMessage } =
  await import("@/features/conversations/inngest/process-message");

const MAIN = "anthropic:claude-opus-5-5";
const BACKUP = "openai:gpt-5.4";
const CHEAP = "google:gemini-3.8-flash";

const run = (modelRef = MAIN) => runAgent(processMessage, modelRef);

const mutations = (name: string) =>
  fake.mutation.mock.calls
    .filter(([ref]) => getFunctionName(ref) === name)
    .map(([, args]) => args);
/** How each helper ended, by the id of the call that started it. */
const ends = () =>
  mutations("system:updateHelper").filter((args) => args.status);

const start = (title: string, kind = "research") => ({
  name: "runHelper",
  input: { title, kind, instructions: `Do ${title}` },
});
const read = (path: string) => ({
  name: "readFiles",
  input: { paths: [path] },
});
const remove = (path: string) => ({
  name: "deleteFiles",
  input: { paths: [path] },
});
const calls = (...list: { name: string; input: unknown }[]) => ({
  calls: list,
});
const text = (value: string) => ({ text: value });

const promptsOf = (ref: string) =>
  (fake.models[ref] as MockLanguageModelV4).doStreamCalls;
/** The prompt of the last call the agent itself made on `ref`. */
const lastMainPrompt = (ref = MAIN) =>
  JSON.stringify(
    promptsOf(ref).findLast(({ prompt }) =>
      JSON.stringify(prompt).includes("Rebuild the whole app"),
    )?.prompt,
  );
const toolsOf = (ref: string, title: string) =>
  promptsOf(ref)
    .find(({ prompt }) => JSON.stringify(prompt).includes(`# ${title}`))
    ?.tools?.map(({ name }) => name);

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  fake.mutation.mockResolvedValue(true);
  fake.budget.mockResolvedValue(null);
  fake.executeTool.mockImplementation(async ({ toolName }) => `${toolName} ok`);
  fake.loadMcpTools.mockResolvedValue([]);
  fake.callMcpTool.mockResolvedValue("mcp ok");
  fake.models = {};
  fake.settings = {};
  fake.parameterCount = 30e9;
  fake.mode = "agent";
  fake.compared = false;
  fake.meaning = false;
  fake.database = null;
});

describe("helpers", () => {
  it("runs research side by side and gives the agent only the reports", async () => {
    fake.models[MAIN] = sharedModel({
      main: [calls(start("Alpha"), start("Beta")), text("All known.")],
      Alpha: [calls(read("a.ts")), text("Alpha report")],
      Beta: [calls(read("b.ts")), text("Beta report")],
    });
    const { ended, together } = await run();
    expect(ended).toEqual({ status: "completed" });

    // Both could make their first model call at the same time.
    expect(together).toContainEqual([
      "helper-0-call-0-turn-0",
      "helper-0-call-1-turn-0",
    ]);
    // Each read once, whatever was replayed, and under its own helper.
    expect(
      fake.executeTool.mock.calls.map(([call, ctx]) => [
        call.input.paths[0],
        ctx.helperId,
        ctx.mode,
      ]),
    ).toEqual(
      expect.arrayContaining([
        ["a.ts", "helper-0-call-0", "ask"],
        ["b.ts", "helper-0-call-1", "ask"],
      ]),
    );
    expect(fake.executeTool).toHaveBeenCalledTimes(2);

    const prompt = lastMainPrompt();
    expect(prompt).toContain("Alpha report");
    expect(prompt).toContain("Beta report");
    expect(prompt).not.toContain("a.ts");
  });

  it("runs ones that edit one at a time, on the run's files", async () => {
    fake.models[MAIN] = sharedModel({
      main: [
        calls(start("Alpha", "work"), start("Beta", "work")),
        text("Both done."),
      ],
      Alpha: [calls(remove("a.ts")), text("Alpha report")],
      Beta: [calls(remove("b.ts")), text("Beta report")],
    });
    const { steps, together } = await run();
    expect(steps.indexOf("helper-0-call-0-finish")).toBeLessThan(
      steps.indexOf("helper-0-call-1-start"),
    );
    expect(together.every((ready) => ready.length <= 1)).toBe(true);
    expect(
      fake.executeTool.mock.calls.map(([, ctx]) => [
        ctx.messageId,
        ctx.runId,
        ctx.mode,
      ]),
    ).toEqual([
      ["m", "r", "agent"],
      ["m", "r", "agent"],
    ]);
    expect(lastMainPrompt()).toContain("Files it changed: a.ts.");
    // The agent checks the code its helpers changed before it ends.
    expect(steps.some((id) => id.startsWith("self-check-"))).toBe(true);
  });

  it("gives helpers no way to start helpers, ask or keep the plan", async () => {
    fake.models[MAIN] = sharedModel({
      main: [
        calls(start("Alpha"), start("Beta", "work")),
        text("Done with everything."),
      ],
      Alpha: [calls(remove("a.ts")), text("Alpha report")],
      Beta: [calls(start("Gamma")), text("Beta report")],
    });
    await run();
    const research = toolsOf(MAIN, "Alpha")!;
    expect(research).toEqual(expect.arrayContaining(["readFiles"]));
    for (const tool of [
      "deleteFiles",
      "updateFile",
      "runCommand",
      "changeDatabase",
      "runHelper",
      "askUser",
    ]) {
      expect(research).not.toContain(tool);
    }
    const work = toolsOf(MAIN, "Beta")!;
    expect(work).toEqual(expect.arrayContaining(["updateFile", "runCommand"]));
    for (const tool of ["runHelper", "askUser", "updatePlan", "updateRules"]) {
      expect(work).not.toContain(tool);
    }
    expect(fake.executeTool).not.toHaveBeenCalled();
    expect(mutations("system:startHelper")).toHaveLength(2);
  });

  it("lets helpers search by meaning where the agent can", async () => {
    fake.meaning = true;
    fake.models[MAIN] = sharedModel({
      main: [calls(start("Alpha")), text("Done.")],
      Alpha: [text("Alpha report")],
    });
    await run();
    expect(toolsOf(MAIN, "Alpha")).toContain("searchByMeaning");
  });

  it("stops at the limit for a run", async () => {
    const titles = Array.from(
      { length: MAX_HELPERS_PER_RUN + 1 },
      (_, index) => `Part ${index}`,
    );
    fake.models[MAIN] = sharedModel({
      main: [
        calls(...titles.map((title) => start(title))),
        text("That is all."),
      ],
      ...Object.fromEntries(titles.map((title) => [title, [text("Report")]])),
    });
    const { together } = await run();
    expect(mutations("system:startHelper")).toHaveLength(MAX_HELPERS_PER_RUN);
    expect(Math.max(...together.map((ready) => ready.length))).toBe(3);
    expect(lastMainPrompt()).toContain("you already started");
  });

  it("makes a helper that goes on and on write its report", async () => {
    fake.models[MAIN] = sharedModel({
      main: [calls(start("Alpha")), text("Fine.")],
      Alpha: [
        ...Array.from({ length: MAX_HELPER_STEPS - 1 }, () =>
          calls(read("a.ts")),
        ),
        text("What I have"),
      ],
    });
    await run();
    const last = promptsOf(MAIN).findLast(({ prompt }) =>
      JSON.stringify(prompt.at(1)).includes("# Alpha"),
    );
    expect(last?.toolChoice).toEqual({ type: "none" });
    expect(ends()).toEqual([
      expect.objectContaining({ status: "completed", result: "What I have" }),
    ]);
  });

  it.each([
    ["turned off", { helpersEnabled: false }, MAIN, 30e9],
    ["for a small local model", {}, "ollama:llama3.2", 3e9],
  ])("isn't offered when %s", async (_, settings, ref, parameters) => {
    fake.settings = settings;
    fake.parameterCount = parameters;
    fake.models[ref] = sharedModel({ main: [text("Here is my answer.")] });
    await run(ref);
    const [{ tools, prompt }] = promptsOf(ref);
    expect(tools?.map(({ name }) => name)).not.toContain("runHelper");
    expect(JSON.stringify(prompt)).not.toContain("# Helpers");
  });

  it("only researches in Plan mode", async () => {
    fake.mode = "plan";
    fake.models[MAIN] = sharedModel({
      main: [calls(start("Alpha", "work")), text("Here is the plan.")],
    });
    await run();
    expect(mutations("system:startHelper")).toEqual([]);
    expect(promptsOf(MAIN)[0].tools?.map(({ name }) => name)).toContain(
      "runHelper",
    );
  });

  it("goes on without a helper that fails", async () => {
    fake.models[MAIN] = sharedModel({
      main: [calls(start("Alpha")), text("I did it myself.")],
      Alpha: [apiError(400, "bad schema")],
    });
    expect((await run()).ended).toEqual({ status: "completed" });
    expect(ends()).toEqual([expect.objectContaining({ status: "failed" })]);
    expect(lastMainPrompt()).toMatch(/helper .{1,4}Alpha.{1,4} didn't finish/);
  });

  it("ends quietly when the run was stopped meanwhile", async () => {
    fake.mutation.mockImplementation(
      async (ref) => getFunctionName(ref) !== "system:updateHelper",
    );
    fake.models[MAIN] = sharedModel({
      main: [calls(start("Alpha", "work")), text("No.")],
      Alpha: [calls(remove("a.ts")), text("No.")],
    });
    expect((await run()).ended).toEqual({ cancelled: true });
    // Its model was never called, so nothing was paid or changed.
    expect(promptsOf(MAIN)).toHaveLength(1);
    expect(fake.executeTool).not.toHaveBeenCalled();
  });
});

describe("what helpers may do", () => {
  const query = { name: "queryDatabase", input: { sql: "select 1" } };
  const search = { name: "searchWeb", input: { query: "something" } };

  it("keeps rows of the database from leaving through a research helper", async () => {
    fake.database = { provider: "neon" };
    fake.models[MAIN] = sharedModel({
      main: [calls(start("Alpha")), calls(search), text("Done with it.")],
      Alpha: [calls(query), calls(search), text("Report")],
    });
    await run();
    const ran = fake.executeTool.mock.calls.map(([call]) => call.toolName);
    expect(ran).toEqual(["queryDatabase"]);
    // The agent has the report now, so its own search asks the user first.
    expect(mutations("mcp:requestApproval")).toEqual([
      expect.objectContaining({ tool: "searchWeb" }),
    ]);
  });

  it("asks before a command of a helper, and heeds the answer", async () => {
    fake.settings = { commandApproval: "ask" };
    fake.models[MAIN] = sharedModel({
      main: [calls(start("Alpha", "work")), text("Nothing ran.")],
      Alpha: [
        calls({ name: "runCommand", input: { command: "npm test" } }),
        text("Report"),
      ],
    });
    await run();
    expect(mutations("mcp:requestApproval")).toEqual([
      expect.objectContaining({ kind: "command", args: "npm test" }),
    ]);
    // Nobody answered.
    expect(mutations("commands:enqueue")).toEqual([]);
    expect(mutations("system:appendToolActivity")).toContainEqual(
      expect.objectContaining({
        activity: expect.objectContaining({
          summary: "Skipped npm test",
          helperId: "helper-0-call-0",
        }),
      }),
    );
  });

  it("gives research only the MCP tools that read and need no approval", async () => {
    const mcpTool = (name: string, fields: object) => ({
      name: `mcp_docs_${name}`,
      tool: name,
      serverId: "s",
      serverName: "Docs",
      description: name,
      inputSchema: { type: "object", properties: {} },
      readOnly: true,
      needsApproval: false,
      ...fields,
    });
    fake.loadMcpTools.mockResolvedValue([
      mcpTool("find", {}),
      mcpTool("write", { readOnly: false }),
      mcpTool("ask", { needsApproval: true }),
    ]);
    fake.models[MAIN] = sharedModel({
      main: [calls(start("Alpha")), text("Done with it.")],
      Alpha: [calls({ name: "mcp_docs_find", input: {} }), text("Report")],
    });
    await run();
    expect(
      toolsOf(MAIN, "Alpha")!.filter((name) => name.startsWith("mcp_")),
    ).toEqual(["mcp_docs_find"]);
    expect(fake.callMcpTool).toHaveBeenCalledWith(
      expect.objectContaining({ helperId: "helper-0-call-0" }),
      expect.anything(),
      expect.anything(),
    );
  });

  it("stops a helper at the budget before its model is called", async () => {
    fake.settings = { helperModel: CHEAP };
    fake.budget.mockImplementation(async (_: string, ref: string) =>
      ref === CHEAP ? "Budget reached" : null,
    );
    fake.models = {
      [MAIN]: sharedModel({
        main: [calls(start("Alpha")), text("Without it.")],
      }),
      [CHEAP]: sharedModel({ Alpha: [text("Report")] }),
    };
    await run();
    expect(promptsOf(CHEAP)).toHaveLength(0);
    expect(ends()).toEqual([
      expect.objectContaining({ status: "failed", error: "Budget reached" }),
    ]);
  });
});

describe("the models of helpers", () => {
  const script = {
    main: [calls(start("Alpha"), start("Beta")), text("All known.")],
    Alpha: [calls(read("a.ts")), text("Alpha report")],
    Beta: [calls(read("b.ts")), text("Beta report")],
  };
  /** The scripts with helpers that hit an outage after their first step. */
  const failing = (error: Error) => ({
    ...script,
    Alpha: [script.Alpha[0], error],
    Beta: [script.Beta[0], error],
  });

  it("uses the model picked for them and counts what each used", async () => {
    fake.settings = { helperModel: CHEAP };
    fake.models = {
      [MAIN]: sharedModel(script),
      [CHEAP]: sharedModel(script),
    };
    await run();
    expect(promptsOf(MAIN)).toHaveLength(2);
    expect(promptsOf(CHEAP)).toHaveLength(4);
    const alpha = mutations("system:updateHelper").filter(
      (args) => args.usage && args.helperId === "helper-0-call-0",
    );
    // The total so far each time, so a repeated step counts once.
    expect(
      alpha.map(({ usage }) => [usage.modelId, usage.inputTokens]),
    ).toEqual([
      [CHEAP, 100],
      [CHEAP, 200],
    ]);
    // The agent's own calls only.
    expect(mutations("system:finishMessage")[0].usage).toMatchObject({
      inputTokens: 200,
      outputTokens: 20,
    });
  });

  it("works alone in a comparison of two models", async () => {
    fake.settings = { helperModel: CHEAP };
    fake.compared = true;
    fake.models = {
      [MAIN]: sharedModel(script),
      [CHEAP]: sharedModel(script),
    };
    await run();
    expect(promptsOf(CHEAP)).toHaveLength(0);
  });

  it("falls back to the run's model, which leaves the backup unused", async () => {
    fake.settings = { helperModel: CHEAP, backupModel: BACKUP };
    fake.models = {
      [MAIN]: sharedModel(script),
      [CHEAP]: sharedModel(failing(apiError(402))),
      [BACKUP]: sharedModel(script),
    };
    expect((await run()).ended).toEqual({ status: "completed" });
    expect(mutations("system:switchModel")).toEqual([]);
    expect(ends().map(({ result }) => result)).toEqual([
      "Alpha report",
      "Beta report",
    ]);
    // What they read before is still there, and wasn't read again.
    expect(fake.executeTool).toHaveBeenCalledTimes(2);
  });

  it("switches the whole run once when its model fails in the helpers", async () => {
    fake.settings = { backupModel: BACKUP };
    fake.models = {
      [MAIN]: sharedModel(failing(apiError(529, "Overloaded"))),
      [BACKUP]: sharedModel(script),
    };
    const { ended, retried } = await run();
    expect(ended).toEqual({ status: "completed" });
    expect(retried).toBe(0);
    expect(mutations("system:switchModel")).toHaveLength(1);
    expect(fake.executeTool).toHaveBeenCalledTimes(2);
    expect(ends().map(({ result }) => result)).toEqual([
      "Alpha report",
      "Beta report",
    ]);
    // Each got its quick tries first: the agent's call, two reads, 2 × 3.
    expect(promptsOf(MAIN)).toHaveLength(3 + 2 * TRIES);
    // The reply says so.
    expect(mutations("system:updateMessage")).toContainEqual(
      expect.objectContaining({ retrying: MAIN }),
    );

    // The agent goes on with the backup, its open calls answered.
    const prompt = promptsOf(BACKUP).at(-1)!.prompt;
    const ids = (type: string) =>
      prompt.flatMap((message) =>
        typeof message.content === "string"
          ? []
          : message.content.flatMap((part) =>
              part.type === type && "toolCallId" in part
                ? [part.toolCallId]
                : [],
            ),
      );
    expect(ids("tool-call")).toEqual(["earlier_1", "earlier_2"]);
    expect(ids("tool-result")).toEqual(ids("tool-call"));
  });

  it("doesn't switch twice when the backup fails as well", async () => {
    fake.settings = { backupModel: BACKUP };
    fake.models = {
      [MAIN]: sharedModel(failing(apiError(402))),
      [BACKUP]: sharedModel(failing(apiError(402))),
    };
    // The agent itself still gets through.
    expect((await run()).ended).toEqual({ status: "completed" });
    expect(mutations("system:switchModel")).toHaveLength(1);
    expect(ends().map(({ status }) => status)).toEqual(["failed", "failed"]);
  });
});
