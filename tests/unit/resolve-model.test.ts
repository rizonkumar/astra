import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { OllamaStatus } from "@/lib/ai/ollama";

vi.mock("@/lib/convex-server", () => ({
  convex: { query: vi.fn() },
  getInternalKey: () => "test-key",
}));

vi.mock("@/lib/crypto", () => ({
  decryptSecret: (payload: string) => {
    if (payload === "corrupt") throw new Error("bad tag");
    return `plain-${payload}`;
  },
}));

const ollama = vi.hoisted(() => ({
  discoverOllama: vi.fn(),
  resolveOllamaBaseUrl: vi.fn(),
  getOllamaModelMeta: vi.fn(),
}));

vi.mock("@/lib/ai/ollama", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/ai/ollama")>()),
  ...ollama,
  // No memory limit, so the picks don't depend on this machine.
  localOllamaMemoryBudget: () => undefined,
}));

const { resolveDefaultModelRefs, resolveModel } =
  await import("@/lib/ai/resolve-model");
const { AiConfigError } = await import("@/lib/ai/errors");

type Settings = Parameters<typeof resolveDefaultModelRefs>[0];

const CLOUD_ENV_KEYS = [
  "GOOGLE_GENERATIVE_AI_API_KEY",
  "OPENAI_API_KEY",
  "ANTHROPIC_API_KEY",
  "XAI_API_KEY",
  "GROQ_API_KEY",
  "DEEPSEEK_API_KEY",
  "OPENROUTER_API_KEY",
  "FLINT_DEFAULT_CHAT_MODEL",
  "FLINT_DEFAULT_COMPLETION_MODEL",
];

const running = (
  models: { id: string; parameterSize?: string; capabilities?: string[] }[],
): OllamaStatus => ({
  status: "running",
  baseUrl: "http://localhost:11434",
  models,
});

const settingsWith = (overrides: Partial<NonNullable<Settings>>): Settings =>
  ({
    _id: "s",
    _creationTime: 0,
    ownerId: "u",
    providerKeys: [],
    updatedAt: 0,
    ...overrides,
  }) as Settings;

const BUILT_IN = {
  chat: "google:gemini-3.8-flash",
  completion: "google:gemini-3.5-flash-lite",
};

beforeEach(() => {
  for (const name of CLOUD_ENV_KEYS) vi.stubEnv(name, "");
  ollama.resolveOllamaBaseUrl.mockResolvedValue({
    baseUrl: "http://localhost:11434",
    allowed: true,
  });
  ollama.getOllamaModelMeta.mockResolvedValue({
    supportsTools: true,
    parameterCount: 0,
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

describe("resolveDefaultModelRefs", () => {
  const local = running([
    { id: "llama3.2:latest", parameterSize: "3.2B", capabilities: ["tools"] },
    { id: "qwen3:14b", parameterSize: "14.8B", capabilities: ["tools"] },
    { id: "gemma3:1b", parameterSize: "1B", capabilities: ["completion"] },
  ]);

  it("picks local models when Ollama runs and no cloud key exists", async () => {
    expect(await resolveDefaultModelRefs(null, local)).toEqual({
      chat: "ollama:qwen3:14b",
      completion: "ollama:llama3.2:latest",
    });
  });

  const withKey = (provider: "google" | "openai") =>
    settingsWith({
      providerKeys: [
        { provider, encryptedKey: "x", hint: "1234", updatedAt: 0 },
      ],
    });

  it("keeps the cloud defaults when the user saved a key for them", async () => {
    expect(await resolveDefaultModelRefs(withKey("google"), local)).toEqual(
      BUILT_IN,
    );
  });

  it("uses the provider the user has a key for", async () => {
    expect(await resolveDefaultModelRefs(withKey("openai"), local)).toEqual({
      chat: "openai:gpt-5.5",
      completion: "openai:gpt-5.4-mini",
    });
    // The server's choice is no use to someone without a key for it.
    vi.stubEnv("FLINT_DEFAULT_CHAT_MODEL", "anthropic:claude-opus-5-5");
    expect((await resolveDefaultModelRefs(withKey("openai"), local)).chat).toBe(
      "openai:gpt-5.5",
    );
  });

  it("uses the provider the server has a key for", async () => {
    vi.stubEnv("GROQ_API_KEY", "gsk_test");
    // Groq's one model does both.
    expect(await resolveDefaultModelRefs(null, local)).toEqual({
      chat: "groq:openai/gpt-oss-120b",
      completion: "groq:openai/gpt-oss-120b",
    });
  });

  it("keeps the cloud defaults when Ollama is not running", async () => {
    expect(
      await resolveDefaultModelRefs(null, {
        status: "unreachable",
        baseUrl: "http://localhost:11434",
        models: [],
      }),
    ).toEqual(BUILT_IN);
  });

  it("asks Ollama itself when no status is passed", async () => {
    ollama.discoverOllama.mockResolvedValue(local);
    const settings = settingsWith({ ollamaBaseUrl: "http://10.1.2.3:11434" });
    expect((await resolveDefaultModelRefs(settings)).chat).toBe(
      "ollama:qwen3:14b",
    );
    expect(ollama.discoverOllama).toHaveBeenCalledWith("http://10.1.2.3:11434");
  });

  it("lets the deployment's override win over local picks", async () => {
    vi.stubEnv("FLINT_DEFAULT_CHAT_MODEL", "ollama:my-model");
    expect(await resolveDefaultModelRefs(null, local)).toEqual({
      chat: "ollama:my-model",
      completion: "ollama:llama3.2:latest",
    });
  });

  it("falls back to the built-in default when no local model fits", async () => {
    expect(await resolveDefaultModelRefs(null, running([]))).toEqual(BUILT_IN);
  });
});

describe("resolveModel", () => {
  it("prefers the explicit ref, then the saved one", async () => {
    const settings = settingsWith({ chatModel: "ollama:saved" });
    expect(
      (
        await resolveModel({
          userId: "u",
          purpose: "chat",
          settings,
          modelRef: "ollama:explicit",
        })
      ).modelRef,
    ).toBe("ollama:explicit");
    expect(
      (await resolveModel({ userId: "u", purpose: "chat", settings })).modelRef,
    ).toBe("ollama:saved");
  });

  it("rejects a malformed ref with a config error", async () => {
    await expect(
      resolveModel({
        userId: "u",
        purpose: "chat",
        settings: null,
        modelRef: "nonsense",
      }),
    ).rejects.toThrow(AiConfigError);
  });

  it("asks for a key when neither the user nor the server has one", async () => {
    await expect(
      resolveModel({
        userId: "u",
        purpose: "chat",
        settings: null,
        modelRef: "openai:gpt-5.5",
      }),
    ).rejects.toThrow("Add an OpenAI key in Settings → Providers.");
    await expect(
      resolveModel({
        userId: "u",
        purpose: "chat",
        settings: null,
        modelRef: "groq:openai/gpt-oss-120b",
      }),
    ).rejects.toThrow("Add a Groq key in Settings → Providers.");
  });

  it("uses the user's own key over the server's", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "server-key");
    const settings = settingsWith({
      providerKeys: [
        {
          provider: "anthropic",
          encryptedKey: "corrupt",
          hint: "0000",
          updatedAt: 0,
        },
      ],
    });
    // The user's key wins, so an unreadable one is reported, not skipped.
    await expect(
      resolveModel({
        userId: "u",
        purpose: "chat",
        settings,
        modelRef: "anthropic:claude-haiku-5-5",
      }),
    ).rejects.toThrow("can't be read anymore");
  });

  it("refuses a blocked Ollama URL", async () => {
    ollama.resolveOllamaBaseUrl.mockResolvedValue({
      baseUrl: "http://10.0.0.1:11434",
      allowed: false,
    });
    await expect(
      resolveModel({
        userId: "u",
        purpose: "chat",
        settings: null,
        modelRef: "ollama:llama3.2",
      }),
    ).rejects.toThrow("isn't allowed on a hosted server");
  });

  it("reports tool support for Ollama only when asked", async () => {
    ollama.getOllamaModelMeta.mockResolvedValue({
      supportsTools: false,
      parameterCount: 0,
    });
    const base = {
      userId: "u",
      purpose: "chat" as const,
      settings: null,
      modelRef: "ollama:gemma3:1b",
    };
    expect((await resolveModel(base)).supportsTools).toBeUndefined();
    expect(
      (await resolveModel({ ...base, checkTools: true })).supportsTools,
    ).toBe(false);
  });

  it("adds reasoning options for chat but not completion", async () => {
    vi.stubEnv("OPENAI_API_KEY", "sk-test");
    const settings = settingsWith({
      reasoningEfforts: { "openai:gpt-5.5": "max" },
    });
    const chat = await resolveModel({
      userId: "u",
      purpose: "chat",
      settings,
      modelRef: "openai:gpt-5.5",
    });
    expect(chat.providerOptions).toEqual({
      openai: { reasoningEffort: "high" },
    });
    const completion = await resolveModel({
      userId: "u",
      purpose: "completion",
      settings,
      modelRef: "openai:gpt-5.5",
    });
    expect(completion.providerOptions).toBeUndefined();
  });
});
