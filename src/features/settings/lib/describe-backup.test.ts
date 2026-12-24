import { describe, expect, it } from "vitest";

import type { AvailableModelsResponse } from "@/lib/ai/model-ref";

import { describeBackup } from "./describe-backup";

const CHAT = "openai:gpt-5.4";
const available = {
  models: [
    { ref: "google:gemini-3.8-flash", available: true },
    { ref: "openai:gpt-5.4-mini", available: true },
    { ref: "ollama:phi3", available: true, tools: false },
    { ref: "xai:grok-4.7", available: false, reason: "Add a Grok key" },
  ],
} as unknown as AvailableModelsResponse;

describe("describeBackup", () => {
  it.each([
    [null, null],
    ["google:gemini-3.8-flash", null],
    [CHAT, /is your agent model/],
    ["openai:gpt-5.4-mini", /Both models run on OpenAI/],
    ["ollama:phi3", /can't use tools/],
    ["xai:grok-4.7", /Add a Grok key/],
    ["groq:gone", /isn't available/],
  ])("%s", (backup, expected) => {
    const note = describeBackup(backup, CHAT, available);
    if (expected === null) expect(note).toBeNull();
    else expect(note).toMatch(expected);
  });
});
