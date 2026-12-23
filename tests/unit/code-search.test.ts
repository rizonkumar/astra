import { beforeEach, describe, expect, it, vi } from "vitest";

import { combineMatches } from "@/features/code-search/lib/combine";
import {
  INDEX_SETTINGS,
  placeToFix,
  progressOf,
} from "@/features/code-search/lib/status";
import {
  EMBEDDING_MODELS,
  estimateIndexing,
  findEmbeddingModel,
} from "@/lib/code-index/models";
import { describeAiError } from "@/lib/ai/errors";
import { MODEL_PRICES } from "@/lib/ai/providers";

import type { Id } from "../../convex/_generated/dataModel";

const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  mutation: vi.fn(),
  action: vi.fn(),
  beginSync: vi.fn(),
  syncPart: vi.fn(),
  finishSync: vi.fn(),
  failSync: vi.fn(),
  budgetStop: vi.fn(),
}));

vi.mock("@/lib/convex-server", () => ({
  getInternalKey: () => "key",
  convex: {
    query: mocks.query,
    mutation: mocks.mutation,
    action: mocks.action,
  },
}));
vi.mock("@/lib/crypto", () => ({
  decryptSecret: (text: string) => `plain ${text}`,
}));
vi.mock("@/inngest/client", () => ({
  inngest: {
    send: vi.fn(),
    createFunction: (_: unknown, handler: unknown) => handler,
  },
}));
vi.mock("@/features/usage/server/budget", () => ({
  budgetStop: mocks.budgetStop,
}));
vi.mock("@/features/code-search/server/sync", () => ({
  beginSync: mocks.beginSync,
  syncPart: mocks.syncPart,
  finishSync: mocks.finishSync,
  failSync: mocks.failSync,
}));
vi.mock("@clerk/nextjs/server", () => ({ auth: vi.fn() }));

const { syncCodeIndex } =
  await import("@/features/code-search/server/functions");
const { resolveEmbedder } = await import("@/features/code-search/server/embed");
const { canSearchByMeaning } =
  await import("@/features/code-search/server/search");
const { getToolDefinitions } =
  await import("@/features/conversations/inngest/tools");

const projectId = "p" as Id<"projects">;
const OPENAI = "openai:text-embedding-3-small";

beforeEach(() => vi.resetAllMocks());

describe("the background work on an index", () => {
  const start = {
    syncTo: 5,
    scan: "all" as const,
    since: 0,
    cursor: null as string | null,
  };
  const run = async (from?: typeof start) => {
    const step = {
      run: (_: string, work: () => unknown) => work(),
      sleep: vi.fn(),
      sendEvent: vi.fn(),
    };
    const handler = syncCodeIndex as unknown as (
      context: unknown,
    ) => Promise<unknown>;
    const result = await handler({
      event: { data: { indexId: "i", from } },
      step,
    });
    return { result, step };
  };

  it("goes through the parts, then finishes", async () => {
    mocks.beginSync.mockResolvedValue(start);
    const second = { ...start, cursor: "b" };
    mocks.syncPart
      .mockResolvedValueOnce({ status: "next", position: second })
      .mockResolvedValueOnce({ status: "next", position: null });
    expect((await run()).result).toEqual({ status: "ready" });
    expect(mocks.syncPart).toHaveBeenLastCalledWith("i", second);
    expect(mocks.finishSync).toHaveBeenCalledWith("i", 5);
  });

  it("waits longer each time the provider is busy, then gives up", async () => {
    mocks.beginSync.mockResolvedValue(start);
    mocks.syncPart.mockResolvedValue({
      status: "wait",
      position: start,
      moved: false,
      reason: "Busy.",
    });
    const { result, step } = await run();
    expect(result).toEqual({ status: "failed" });
    expect(step.sleep.mock.calls.map(([, time]) => time)).toEqual([
      "30s",
      "1m",
      "2m",
      "4m",
      "5m",
      "5m",
    ]);
    expect(mocks.failSync).toHaveBeenCalledWith("i", "Busy.");
    expect(mocks.finishSync).not.toHaveBeenCalled();
  });

  it("hands a very long round to another run", async () => {
    mocks.syncPart.mockImplementation(async (_, position) => ({
      status: "next",
      position,
    }));
    const { result, step } = await run(start);
    expect(result).toEqual({ status: "continued" });
    expect(mocks.beginSync).not.toHaveBeenCalled();
    expect(step.sendEvent.mock.calls[0][1].data).toEqual({
      indexId: "i",
      from: start,
    });
  });

  it("stops without a word once the index is turned off", async () => {
    mocks.beginSync.mockResolvedValue(start);
    mocks.syncPart.mockResolvedValue({ status: "gone" });
    expect((await run()).result).toEqual({ status: "gone" });
    expect(mocks.failSync).not.toHaveBeenCalled();
  });
});

describe("whose key is used", () => {
  const own = {
    providerKeys: [{ provider: "openai", encryptedKey: "k", last4: "1" }],
  };

  beforeEach(() => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("OPENAI_API_KEY", ["server", "key"].join("-"));
  });

  it("never the server's, unless it shares them", async () => {
    mocks.query.mockResolvedValue(null);
    await expect(resolveEmbedder("u", OPENAI)).rejects.toThrow(
      "Add an OpenAI key",
    );
    vi.stubEnv("FLINT_SHARED_KEYS", "1");
    expect((await resolveEmbedder("u", OPENAI)).info.dimensions).toBe(768);
  });

  it("the user's own", async () => {
    mocks.query.mockResolvedValue(own);
    expect((await resolveEmbedder("u", OPENAI)).info.ref).toBe(OPENAI);
  });

  it("the agent gets the tool only with a ready index and a key", async () => {
    const answer = (index: unknown, settings: unknown) =>
      mocks.query
        .mockResolvedValueOnce({ index })
        .mockResolvedValueOnce(settings);
    answer(null, own);
    expect(await canSearchByMeaning(projectId, "u")).toBe(false);
    mocks.query.mockReset();
    answer({ id: "i", modelRef: OPENAI }, null);
    expect(await canSearchByMeaning(projectId, "u")).toBe(false);
    mocks.query.mockReset();
    answer({ id: "i", modelRef: OPENAI }, own);
    expect(await canSearchByMeaning(projectId, "u")).toBe(true);
  });
});

describe("the agent's tool", () => {
  it.each(["ask", "plan", "agent"] as const)("%s mode", (mode) => {
    expect(getToolDefinitions(mode)).not.toHaveProperty("searchByMeaning");
    expect(getToolDefinitions(mode, { meaning: true })).toHaveProperty(
      "searchByMeaning",
    );
  });

  it("puts code found both ways first, and keeps snippets short", () => {
    const piece = (path: string, lines = 1) => ({
      path,
      startLine: 10,
      endLine: 9 + lines,
      text: Array.from({ length: lines }, (_, i) => `line ${i}`).join("\n"),
    });
    const found = combineMatches(
      [piece("a.ts"), piece("b.ts", 40)],
      [
        { path: "b.ts", matches: [{ line: 3, text: "pay" }] },
        { path: "c.ts", matches: [{ line: 7, text: "pay" }] },
        { path: "empty.ts", matches: [] },
      ],
    );
    expect(found.map(({ path }) => path)).toEqual(["b.ts", "a.ts", "c.ts"]);
    expect(found[0].text).toContain("=== b.ts:10-49 ===\n10: line 0");
    expect(found[0].text).toContain("… 26 more lines");
    expect(found[2].text).toBe("=== c.ts ===\n7: pay");
  });
});

describe("models", () => {
  it("keep an Ollama tag, and refuse unknown ones", () => {
    expect(findEmbeddingModel("ollama:qwen3-embedding:0.6b")).toMatchObject({
      ref: "ollama:qwen3-embedding:0.6b",
      dimensions: 1024,
    });
    expect(findEmbeddingModel("ollama:llama3.2")).toBeNull();
    expect(findEmbeddingModel("openai:gpt-5.5")).toBeNull();
  });

  it("have refs of their own", () => {
    const refs = EMBEDDING_MODELS.map(({ ref }) => ref);
    expect(new Set(refs).size).toBe(refs.length);
    expect(refs.filter((ref) => ref in MODEL_PRICES)).toEqual([]);
  });

  it("estimate the cost from the size", () => {
    const size = { chars: 3_500_000 - 60_000, pieces: 1000 };
    expect(estimateIndexing(OPENAI, size)).toEqual({
      tokens: 1_000_000,
      costUsd: 0.02,
    });
    expect(estimateIndexing("ollama:embeddinggemma", size).costUsd).toBe(0);
  });
});

it("shows progress of the first build only, and never 100 early", () => {
  const status = { searchable: false, total: 10, files: 4, leftOut: 1 };
  expect(progressOf(status)).toBe(50);
  expect(progressOf({ ...status, files: 12 })).toBe(99);
  expect(progressOf({ ...status, total: null })).toBeNull();
  expect(progressOf({ ...status, searchable: true })).toBeNull();
});

describe("what an error asks for", () => {
  it("a key, Ollama's settings, another model, or only time", () => {
    expect(placeToFix("Add a Gemini key in Settings → Providers.")).toBe(
      "providers",
    );
    expect(placeToFix("Use a public URL in Settings → Local models.")).toBe(
      "local",
    );
    expect(placeToFix("Ollama is having trouble right now.")).toBeNull();
    expect(placeToFix("It has a size we can't use. Pick another model.")).toBe(
      "index",
    );
  });

  it("another model for the index, not for the chat", () => {
    const missing = { statusCode: 404, message: "not found" };
    const message = describeAiError(missing, "ollama", INDEX_SETTINGS)?.message;
    expect(message).toBe(
      "Ollama doesn't recognize this model. Pick another one in the index's settings.",
    );
    expect(placeToFix(message ?? "")).toBe("index");
    expect(describeAiError(missing, "ollama")?.message).toContain(
      "Settings → Models",
    );
  });
});
