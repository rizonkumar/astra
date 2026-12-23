import type { ModelMessage } from "ai";
import { describe, expect, it } from "vitest";

import {
  backupProblem,
  describeSwitchReason,
  notSwitchedMessage,
  shortModelName,
  toPortableMessages,
  type BackupCandidate,
  type RunState,
} from "./backup-model";
import { describeFailureKind } from "./failure-kind";

const backup = (fields: Partial<BackupCandidate> = {}): BackupCandidate => ({
  modelRef: "openai:gpt-5.4",
  supportsTools: true,
  small: false,
  contextLimit: 400_000,
  ...fields,
});

const state = (fields: Partial<RunState> = {}): RunState => ({
  modelRef: "google:gemini-3.8-flash",
  reason: "unavailable",
  small: false,
  toolCount: 20,
  instructions: "Be good.",
  messages: [{ role: "user", content: "Hi" }],
  ...fields,
});

const withFile = (mediaType: string): ModelMessage[] => [
  {
    role: "user",
    content: [
      { type: "file", mediaType, data: new URL("https://files.test/a") },
    ],
  },
];

describe("shortModelName", () => {
  it("leaves a name that fits alone, with its slash", () => {
    expect(shortModelName("qwen/qwen3-coder")).toBe("qwen/qwen3-coder");
  });

  it("drops where the model is from first", () => {
    expect(
      shortModelName("some-long-publisher-name/Llama-3.3-70B-Instruct"),
    ).toBe("Llama-3.3-70B-Instruct");
  });

  it("then cuts the middle, keeping the end", () => {
    const short = shortModelName(
      "hf.co/unsloth/Qwen3-Coder-30B-A3B-Instruct-GGUF:Q4_K_M",
    );
    expect(short).toBe("Qwen3-Coder-30B-A3B-…GGUF:Q4_K_M");
    expect(short.length).toBeLessThanOrEqual(32);
  });
});

describe("backupProblem", () => {
  it("lets a model that fits take over", () => {
    expect(backupProblem(backup(), state())).toBeNull();
  });

  it("needs tools only for a run that uses them", () => {
    const noTools = backup({ supportsTools: false });
    expect(backupProblem(noTools, state())).toMatch(/can't use tools/);
    expect(backupProblem(noTools, state({ toolCount: 0 }))).toBeNull();
  });

  it("needs to read the thread's images and PDFs", () => {
    const blind = backup({ modelRef: "groq:openai/gpt-oss-120b" });
    const grok = backup({ modelRef: "xai:grok-4.7" });
    const image = withFile("image/png");
    const pdf = withFile("application/pdf");
    expect(backupProblem(blind, state({ messages: image }))).toMatch(/images/);
    expect(backupProblem(grok, state({ messages: image }))).toBeNull();
    expect(backupProblem(grok, state({ messages: pdf }))).toMatch(/PDFs/);
    expect(backupProblem(backup(), state({ messages: pdf }))).toBeNull();
  });

  it("needs room for the thread, but an unknown window is fine", () => {
    const messages: ModelMessage[] = [
      { role: "user", content: "x".repeat(200_000) },
    ];
    expect(
      backupProblem(backup({ contextLimit: 32_000 }), state({ messages })),
    ).toMatch(/too long/);
    expect(
      backupProblem(backup({ contextLimit: undefined }), state({ messages })),
    ).toBeNull();
  });

  it("drops old tool results before calling a thread too long", () => {
    const result = (id: string): ModelMessage => ({
      role: "tool",
      content: [
        {
          type: "tool-result",
          toolCallId: id,
          toolName: "readFiles",
          output: { type: "text", value: "x".repeat(60_000) },
        },
      ],
    });
    const messages = [result("1"), result("2"), result("3")];
    expect(
      backupProblem(backup({ contextLimit: 40_000 }), state({ messages })),
    ).toBeNull();
  });

  it("rejects a model that shares the outage", () => {
    const mini = backup({ modelRef: "openai:gpt-5.4-mini" });
    const onOpenAi = { modelRef: "openai:gpt-5.4" };
    expect(backupProblem(backup(), state(onOpenAi))).toMatch(/that failed/);
    expect(
      backupProblem(mini, state({ ...onOpenAi, reason: "no_credit" })),
    ).toMatch(/runs on OpenAI too/);
    expect(
      backupProblem(mini, state({ ...onOpenAi, reason: "rate_limit" })),
    ).toBeNull();
  });

  it("keeps small local models from a larger one's work", () => {
    const small = backup({ modelRef: "ollama:llama3.2", small: true });
    expect(backupProblem(small, state())).toMatch(/too small/);
    expect(backupProblem(small, state({ toolCount: 0 }))).toBeNull();
  });
});

describe("toPortableMessages", () => {
  it("leaves out what only the first provider can read", () => {
    const own = { openai: { itemId: "rs_1" } };
    const messages: ModelMessage[] = [
      {
        role: "user",
        content: [{ type: "text", text: "Go", providerOptions: own }],
      },
      {
        role: "assistant",
        content: [
          { type: "reasoning", text: "secret", providerOptions: own },
          { type: "text", text: "Reading.", providerOptions: own },
          {
            type: "tool-call",
            toolCallId: "call:1|fc",
            toolName: "readFiles",
            input: "not json",
            providerOptions: own,
          },
        ],
        providerOptions: own,
      },
      {
        role: "tool",
        content: [
          {
            type: "tool-result",
            toolCallId: "call:1|fc",
            toolName: "readFiles",
            output: { type: "text", value: "ok" },
            providerOptions: own,
          },
        ],
      },
      { role: "assistant", content: [{ type: "reasoning", text: "only" }] },
    ];
    expect(toPortableMessages(messages)).toEqual([
      { role: "user", content: [{ type: "text", text: "Go" }] },
      {
        role: "assistant",
        content: [
          { type: "text", text: "Reading." },
          {
            type: "tool-call",
            toolCallId: "earlier_1",
            toolName: "readFiles",
            input: {},
          },
        ],
      },
      {
        role: "tool",
        content: [
          {
            type: "tool-result",
            toolCallId: "earlier_1",
            toolName: "readFiles",
            output: { type: "text", value: "ok" },
          },
        ],
      },
    ]);
  });

  it("keeps files, and doesn't change the original", () => {
    const messages = withFile("image/png");
    const copy = toPortableMessages(messages);
    expect(copy).toEqual(messages);
    expect(copy[0]).not.toBe(messages[0]);
  });
});

describe("the words for it", () => {
  it("names the provider and why", () => {
    expect(
      describeSwitchReason({
        from: "google:gemini-3.8-flash",
        reason: "rate_limit",
      }),
    ).toBe("Gemini reached its rate limit");
  });

  it("keeps the error card's own title and actions", () => {
    const text = notSwitchedMessage(
      "OpenAI is having trouble right now. Try again shortly.",
      "groq:openai/gpt-oss-120b",
      "this thread is too long for it",
    );
    expect(text).toMatch(/GPT-OSS 120B: this thread is too long for it\.$/);
    expect(describeFailureKind(text).kind).toBe("provider_down");
  });
});
