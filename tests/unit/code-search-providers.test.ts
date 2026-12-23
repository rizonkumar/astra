import { afterEach, describe, expect, it, vi } from "vitest";

import type { Id } from "../../convex/_generated/dataModel";

const mocks = vi.hoisted(() => ({ settings: null as unknown }));

vi.mock("@/lib/convex-server", () => ({
  getInternalKey: () => "key",
  convex: { query: async () => mocks.settings },
}));
vi.mock("@/lib/crypto", () => ({ decryptSecret: (text: string) => text }));

const { embedPieces, embedQuestion, listModelChoices, resolveEmbedder } =
  await import("@/features/code-search/server/embed");

/** Answers like the provider would, and keeps the requests. */
const fakeFetch = (reply: (body: never, url: string) => unknown) => {
  const requests: { url: string; body: Record<string, unknown> }[] = [];
  vi.stubGlobal(
    "fetch",
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      requests.push({ url, body });
      return Response.json(reply(body as never, url));
    },
  );
  return requests;
};

const vector = (size: number) => new Array<number>(size).fill(0.123456789);
const keyFor = (provider: string) => {
  mocks.settings = {
    _id: "s" as Id<"userSettings">,
    providerKeys: [{ provider, encryptedKey: "k", last4: "k" }],
  };
};

afterEach(() => vi.unstubAllGlobals());

/** Ollama's times, in nanoseconds. */
const timings = { total_duration: 14, load_duration: 1 };

const pieces = [
  { path: "a.ts", text: "one" },
  { path: "b.ts", text: "two" },
];

describe("what each provider is asked", () => {
  it("Gemini: a size, and its words for code", async () => {
    keyFor("google");
    const requests = fakeFetch((body: { requests?: unknown[] }) =>
      body.requests
        ? { embeddings: body.requests.map(() => ({ values: vector(768) })) }
        : { embedding: { values: vector(768) } },
    );
    const embedder = await resolveEmbedder("u", "google:gemini-embedding-2");
    const { embeddings, usage } = await embedPieces(embedder, pieces);
    expect(embeddings).toHaveLength(2);
    expect(embeddings[0][0]).toBe(0.123457);
    // It doesn't report tokens, so they are estimated.
    expect(usage.tokens).toBeGreaterThan(0);
    await embedQuestion(embedder, "where?");
    const sent = JSON.stringify(requests);
    expect(sent).toContain("title: a.ts | text: one");
    expect(sent).toContain("task: code retrieval | query: where?");
    expect(sent.match(/"outputDimensionality":768/g)?.length).toBe(3);
  });

  it.each([
    ["openai:text-embedding-3-large", "https://api.openai.com/v1/embeddings"],
    [
      "openrouter:openai/text-embedding-3-small",
      "https://openrouter.ai/api/v1/embeddings",
    ],
  ])("%s: a size", async (ref, url) => {
    keyFor(ref.split(":")[0]);
    const requests = fakeFetch((body: { input: string[] }) => ({
      object: "list",
      model: "m",
      data: body.input.map((_, index) => ({
        object: "embedding",
        index,
        embedding: vector(768),
      })),
      usage: { prompt_tokens: 9, total_tokens: 9 },
    }));
    const { embeddings, usage } = await embedPieces(
      await resolveEmbedder("u", ref),
      pieces,
    );
    expect(embeddings).toHaveLength(2);
    expect(usage.tokens).toBe(9);
    expect(requests).toHaveLength(1);
    expect(requests[0].url).toBe(url);
    expect(requests[0].body).toMatchObject({
      dimensions: 768,
      input: ["a.ts\none", "b.ts\ntwo"],
    });
  });

  it("Ollama: its embed address, with the tag kept", async () => {
    mocks.settings = null;
    const requests = fakeFetch((body: { input: string[] }) => ({
      model: "m",
      embeddings: body.input.map(() => vector(1024)),
      prompt_eval_count: 4,
      ...timings,
    }));
    const { usage } = await embedPieces(
      await resolveEmbedder("u", "ollama:qwen3-embedding:0.6b"),
      pieces,
    );
    expect(requests[0].url).toMatch(/\/api\/embed$/);
    expect(requests[0].body).toMatchObject({
      model: "qwen3-embedding:0.6b",
      dimensions: 1024,
    });
    expect(usage.costUsd).toBe(0);
  });

  it("refuses vectors of another size", async () => {
    mocks.settings = null;
    fakeFetch(() => ({
      model: "m",
      embeddings: [vector(512)],
      prompt_eval_count: 4,
      ...timings,
    }));
    await expect(
      embedQuestion(
        await resolveEmbedder("u", "ollama:embeddinggemma"),
        "where?",
      ),
    ).rejects.toThrow("size Flint can't use");
  });
});

it("lists what is missing for each model", async () => {
  keyFor("openai");
  vi.stubEnv("NODE_ENV", "production");
  fakeFetch((_, url) =>
    url.endsWith("/api/tags")
      ? { models: [{ model: "embeddinggemma:latest" }] }
      : { capabilities: ["embedding"] },
  );
  const choices = await listModelChoices("u");
  expect(Object.fromEntries(choices.map((c) => [c.ref, c.missing]))).toEqual({
    "google:gemini-embedding-2": "key",
    "openai:text-embedding-3-small": null,
    "openai:text-embedding-3-large": null,
    "openrouter:openai/text-embedding-3-small": "key",
    "openrouter:google/gemini-embedding-2": "key",
    "ollama:embeddinggemma": null,
    "ollama:qwen3-embedding": "install",
    "ollama:nomic-embed-text": "install",
  });
});
