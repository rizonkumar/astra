import { APICallError, type LanguageModel } from "ai";
import { MockLanguageModelV4, simulateReadableStream } from "ai/test";
import { getFunctionName } from "convex/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The whole agent run against fake models: Inngest's step replay is imitated
 * (each pass runs one new step, finished ones come from memory), so a tool
 * that ran twice or a step that changed on replay shows.
 */
const fake = vi.hoisted(() => ({
  models: {} as Record<string, unknown>,
  settings: {} as Record<string, unknown>,
  compared: false,
  conversation: {} as Record<string, unknown>,
  budget: vi.fn(),
  executeTool: vi.fn(),
  mutation: vi.fn(),
  loadMcpTools: vi.fn(),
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
const MAX_ATTEMPTS = 3;

const apiError = (statusCode: number, message = "failed") =>
  new APICallError({
    message,
    statusCode,
    url: "https://api.test",
    requestBodyValues: {},
    isRetryable: false,
  });

type Turn = { text: string } | { edit: string } | Error;

const usage = {
  inputTokens: { total: 100, noCache: 100, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 10, text: 10, reasoning: 0 },
};

/** A model that takes `turns` in order; its last one repeats. */
const model = (...turns: Turn[]) => {
  let call = 0;
  return new MockLanguageModelV4({
    doStream: async () => {
      const turn = turns[Math.min(call++, turns.length - 1)];
      if (turn instanceof Error) throw turn;
      const signed = { anthropic: { signature: "SIGNATURE" } };
      const chunks =
        "text" in turn
          ? [
              { type: "text-start", id: "t" },
              { type: "text-delta", id: "t", delta: turn.text },
              { type: "text-end", id: "t" },
            ]
          : [
              { type: "reasoning-start", id: "r" },
              { type: "reasoning-delta", id: "r", delta: "hidden thought" },
              { type: "reasoning-end", id: "r", providerMetadata: signed },
              {
                type: "tool-call",
                toolCallId: `toolu:${turn.edit}`,
                toolName: "deleteFiles",
                input: JSON.stringify({ paths: [turn.edit] }),
                providerMetadata: signed,
              },
            ];
      return {
        stream: simulateReadableStream({
          chunks: [
            { type: "stream-start", warnings: [] },
            ...chunks,
            {
              type: "finish",
              usage,
              finishReason: {
                unified: "text" in turn ? "stop" : "tool-calls",
                raw: undefined,
              },
            },
          ] as never[],
        }),
      };
    },
  });
};

const calls = (name: string) =>
  fake.mutation.mock.calls
    .filter(([ref]) => getFunctionName(ref) === `system:${name}`)
    .map(([, args]) => args);

type Handler = (ctx: unknown) => Promise<unknown>;

/** Runs the function as Inngest does: one new step per pass, with retries. */
const run = async () => {
  const handler = (processMessage as unknown as { fn: Handler }).fn;
  const memory = new Map<string, { value?: unknown; error?: Error }>();
  let attempt = 0;
  for (let pass = 0; pass < 200; pass++) {
    let resume!: () => void;
    const stepped = new Promise<"stepped">((resolve) => {
      resume = () => resolve("stepped");
    });
    let ranOne = false;
    const step = {
      run: async (id: string, fn: () => unknown) => {
        const known = memory.get(id);
        if (known?.error) throw known.error;
        if (known) return known.value;
        if (ranOne) return new Promise(() => {});
        ranOne = true;
        try {
          const value = await fn();
          memory.set(id, { value: JSON.parse(JSON.stringify(value ?? null)) });
          attempt = 0;
        } catch (error) {
          const final =
            (error as Error).name === "NonRetriableError" ||
            ++attempt >= MAX_ATTEMPTS;
          if (final) {
            // Only the message survives the trip through Inngest.
            memory.set(id, { error: new Error((error as Error).message) });
            attempt = 0;
          }
        }
        resume();
        return new Promise(() => {});
      },
      sendEvent: async () => undefined,
      waitForEvent: async () => null,
    };
    const ended = await Promise.race([
      stepped,
      handler({
        event: {
          data: {
            messageId: "m",
            runId: "r",
            conversationId: "c",
            projectId: "p",
            userId: "u",
            modelRef: MAIN,
          },
        },
        step,
        attempt,
        maxAttempts: MAX_ATTEMPTS,
      }),
    ]);
    if (ended !== "stepped") return { ended, steps: [...memory.keys()] };
  }
  throw new Error("The run never ended");
};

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

  it("retries an outage first, then switches", async () => {
    const main = model(apiError(529, "Overloaded"));
    fake.models = { [MAIN]: main, [BACKUP]: model({ text: "Hello." }) };
    const { ended } = await run();
    expect(ended).toEqual({ status: "completed" });
    expect(main.doStreamCalls).toHaveLength(MAX_ATTEMPTS);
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
    expect(calls("finishMessage")[0]).toMatchObject({ status: "completed" });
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
