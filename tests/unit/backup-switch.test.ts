import type { LanguageModel } from "ai";
import type { MockLanguageModelV4 } from "ai/test";
import { getFunctionName } from "convex/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { apiError, MAX_ATTEMPTS, TRIES, model, runAgent } from "./agent-run";

/** The whole agent run against fake models (see `agent-run.ts`). */
const fake = vi.hoisted(() => ({
  models: {} as Record<string, unknown>,
  settings: {} as Record<string, unknown>,
  compared: false,
  conversation: {} as Record<string, unknown>,
  budget: vi.fn(),
  executeTool: vi.fn(),
  mutation: vi.fn(),
  loadMcpTools: vi.fn(),
  wait: vi.fn(),
  history: [] as unknown[],
}));

vi.mock("@/lib/convex-server", () => ({
  getInternalKey: () => "key",
  convex: {
    mutation: fake.mutation,
    query: async (ref: Parameters<typeof getFunctionName>[0]) => {
      switch (getFunctionName(ref)) {
        case "system:getConversation":
          return { conversation: fake.conversation };
        case "system:getMessage":
          return { message: { mode: "agent" } };
        case "system:getThreadHistory":
          return { summary: null, canCompact: false, messages: fake.history };
        case "system:isCompared":
          return fake.compared;
        case "system:getAttachmentUrls":
          return ["https://files.test/shot.png"];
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
        supportsTools: !modelRef.includes("no-tools"),
        parameterCount: modelRef.startsWith("ollama:") ? 30e9 : 0,
      };
    },
  };
});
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
vi.mock("@/features/conversations/inngest/wait", () => ({ wait: fake.wait }));
vi.mock("@/features/mcp/server/run", async (original) => ({
  ...(await original<typeof import("@/features/mcp/server/run")>()),
  loadMcpTools: fake.loadMcpTools,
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

const calls = (name: string) =>
  fake.mutation.mock.calls
    .filter(([ref]) => getFunctionName(ref) === `system:${name}`)
    .map(([, args]) => args);

const run = () => runAgent(processMessage, MAIN);

/** Time spent between tries of a model. */
const waited = () =>
  fake.wait.mock.calls.reduce((sum, [ms]) => sum + (ms as number), 0);
/** The models the thread was told aren't answering. */
const retrying = () =>
  calls("updateMessage").flatMap(({ retrying }) => retrying ?? []);

const promptOf = (used: LanguageModel) =>
  JSON.stringify((used as MockLanguageModelV4).doStreamCalls.at(-1)?.prompt);

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  fake.mutation.mockResolvedValue(true);
  fake.budget.mockResolvedValue(null);
  fake.executeTool.mockResolvedValue("Deleted.");
  fake.loadMcpTools.mockResolvedValue([]);
  fake.models = {};
  fake.settings = { backupModel: BACKUP };
  fake.compared = false;
  fake.conversation = {};
  fake.history = [
    { _id: "1", role: "user", content: "Delete the files a.md and b.md" },
  ];
});

describe("a run whose model goes down", () => {
  it("goes on with the backup and never runs a tool twice", async () => {
    const main = model({ edit: "a.md" }, apiError(402));
    const backup = model({ edit: "b.md" }, { text: "Both are gone." });
    fake.models = { [MAIN]: main, [BACKUP]: backup };

    expect((await run()).ended).toEqual({ status: "completed" });

    expect(fake.executeTool.mock.calls.map(([call]) => call.input)).toEqual([
      { paths: ["a.md"] },
      { paths: ["b.md"] },
    ]);
    // The first model's spend, under its own name.
    expect(calls("switchModel")).toEqual([
      expect.objectContaining({
        to: BACKUP,
        reason: "no_credit",
        usage: expect.objectContaining({ inputTokens: 100, outputTokens: 10 }),
      }),
    ]);
    // The backup's own two calls only, at its own price.
    expect(calls("finishMessage")).toEqual([
      expect.objectContaining({
        status: "completed",
        content: "Both are gone.",
        usage: {
          inputTokens: 200,
          outputTokens: 20,
          costUsd: (200 * 1.25 + 20 * 10) / 1e6,
        },
      }),
    ]);
  });

  it("gives the backup the work so far without the first model's own parts", async () => {
    const backup = model({ text: "Done." });
    fake.models = {
      [MAIN]: model({ edit: "a.md" }, apiError(402)),
      [BACKUP]: backup,
    };
    await run();
    const prompt = promptOf(backup);
    expect(prompt).toContain("a.md");
    expect(prompt).toContain("Deleted.");
    expect(prompt).not.toMatch(/SIGNATURE|hidden thought|toolu:/);
  });

  it("tries a few times within seconds, then switches", async () => {
    const main = model(apiError(529, "Overloaded"));
    fake.models = { [MAIN]: main, [BACKUP]: model({ text: "Hello." }) };
    const { ended, retried } = await run();
    expect(ended).toEqual({ status: "completed" });
    expect(main.doStreamCalls).toHaveLength(TRIES);
    // None of the step's own retries, which come up to a minute apart.
    expect(retried).toBe(0);
    expect(waited()).toBe(6_000);
    expect(retrying()).toEqual([MAIN, MAIN, MAIN]);
    expect(calls("switchModel")).toEqual([
      expect.objectContaining({ reason: "overloaded", usage: undefined }),
    ]);
  });

  it("stays with the model when a retry works", async () => {
    fake.models = {
      [MAIN]: model(apiError(500), { text: "Back again." }),
      [BACKUP]: model({ text: "No." }),
    };
    await run();
    expect(calls("switchModel")).toEqual([]);
    expect(calls("finishMessage")[0]).toMatchObject({
      status: "completed",
      // Of the call that worked only.
      usage: { inputTokens: 100, outputTokens: 10 },
    });
    expect(retrying()).toEqual([MAIN]);
  });

  it("doesn't wait at all without credit", async () => {
    const main = model(apiError(429, "insufficient_quota"));
    fake.models = { [MAIN]: main, [BACKUP]: model({ text: "Hello." }) };
    await run();
    expect(main.doStreamCalls).toHaveLength(1);
    expect(waited()).toBe(0);
    expect(calls("switchModel")).toHaveLength(1);
  });

  it.each([
    ["without a backup", {}, false],
    ["when the backup can't take over", { backupModel: BACKUP }, true],
  ])("is as patient as before %s", async (_, settings, compared) => {
    fake.settings = settings;
    fake.compared = compared;
    const main = model(apiError(503));
    fake.models = { [MAIN]: main, [BACKUP]: model({ text: "No." }) };
    const { ended, retried } = await run();
    expect(ended).toEqual({ status: "failed" });
    expect(retried).toBe(MAX_ATTEMPTS - 1);
    expect(main.doStreamCalls).toHaveLength(MAX_ATTEMPTS * TRIES);
    expect(new Set(retrying())).toEqual(new Set([MAIN]));
  });

  it("stops trying once the run is stopped", async () => {
    fake.mutation.mockImplementation(
      async (ref, args) =>
        getFunctionName(ref) !== "system:updateMessage" || !args.retrying,
    );
    const main = model(apiError(503));
    fake.models = { [MAIN]: main, [BACKUP]: model({ text: "No." }) };
    expect((await run()).ended).toEqual({ cancelled: true });
    expect(main.doStreamCalls).toHaveLength(1);
  });

  it("switches at most once", async () => {
    fake.models = {
      [MAIN]: model(apiError(402)),
      [BACKUP]: model(apiError(402)),
    };
    expect((await run()).ended).toEqual({ status: "failed" });
    expect(calls("switchModel")).toHaveLength(1);
    expect(calls("finishMessage")[0].error).toMatch(/^Your OpenAI account/);
  });

  it.each([
    ["a bad request", apiError(400, "bad schema")],
    ["a refused prompt", apiError(400, "blocked by content policy")],
    ["a rejected key", apiError(401)],
  ])("doesn't switch for %s", async (_, error) => {
    const backup = model({ text: "No." });
    fake.models = { [MAIN]: model(error), [BACKUP]: backup };
    expect((await run()).ended).toEqual({ status: "failed" });
    expect(calls("switchModel")).toEqual([]);
    expect(backup.doStreamCalls).toHaveLength(0);
  });

  it("fails as before without a backup", async () => {
    fake.settings = {};
    fake.models = { [MAIN]: model(apiError(402)) };
    await run();
    expect(calls("finishMessage")[0]).toMatchObject({
      status: "failed",
      error: expect.stringMatching(/no credit left/),
    });
    expect(calls("finishMessage")[0].error).not.toContain("backup");
  });

  it("doesn't switch in a comparison, and says so", async () => {
    fake.compared = true;
    fake.models = {
      [MAIN]: model(apiError(402)),
      [BACKUP]: model({ text: "No." }),
    };
    await run();
    expect(calls("switchModel")).toEqual([]);
    expect(calls("finishMessage")[0].error).toMatch(/compares two models/);
  });

  it("doesn't switch past the monthly budget", async () => {
    fake.budget.mockImplementation(async (_: string, ref: string) =>
      ref === BACKUP ? "Budget reached" : null,
    );
    fake.models = {
      [MAIN]: model(apiError(402)),
      [BACKUP]: model({ text: "No." }),
    };
    await run();
    expect(calls("switchModel")).toEqual([]);
    expect(calls("finishMessage")[0].error).toMatch(/budget is used up/);
  });

  it("says when the backup has no key", async () => {
    fake.models = { [MAIN]: model(apiError(402)) };
    await run();
    expect(calls("finishMessage")[0].error).toMatch(
      /GPT-5\.4: it isn't set up/,
    );
  });

  it("checks the budget for the backup from then on", async () => {
    fake.models = {
      [MAIN]: model(apiError(402)),
      [BACKUP]: model({ edit: "a.md" }, { text: "Done." }),
    };
    await run();
    expect(fake.budget.mock.calls.at(-1)).toEqual(["u", BACKUP]);
  });

  it("ends quietly when the run was stopped meanwhile", async () => {
    fake.mutation.mockImplementation(
      async (ref) => getFunctionName(ref) !== "system:switchModel",
    );
    const backup = model({ text: "No." });
    fake.models = { [MAIN]: model(apiError(402)), [BACKUP]: backup };
    expect((await run()).ended).toEqual({ cancelled: true });
    expect(backup.doStreamCalls).toHaveLength(0);
  });

  it("loads the tools again for a local backup", async () => {
    const local = "ollama:qwen3:30b";
    fake.settings = { backupModel: local };
    fake.models = {
      [MAIN]: model(apiError(402)),
      [local]: model({ text: "Done." }),
    };
    await run();
    expect(
      fake.loadMcpTools.mock.calls.map(([, options]) => options.localModel),
    ).toEqual([false, true]);
  });
});
