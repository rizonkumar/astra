import type { ModelMessage } from "ai";
import { describe, expect, it } from "vitest";

import { dropOldToolResults } from "./context-room";

const answer = (value: string): ModelMessage => ({
  role: "tool",
  content: [
    {
      type: "tool-result",
      toolCallId: "c",
      toolName: "readFiles",
      output: { type: "text", value },
    },
  ],
});
const lengths = (messages: ModelMessage[]) =>
  messages.map((message) =>
    message.role === "tool" && message.content[0].type === "tool-result"
      ? String((message.content[0].output as { value: string }).value).length
      : -1,
  );

describe("dropOldToolResults", () => {
  const long = "x".repeat(1_200);

  it("leaves a conversation that fits alone", () => {
    const messages = [answer(long), answer(long)];
    dropOldToolResults(messages, 1_000);
    expect(lengths(messages)).toEqual([1_200, 1_200]);
  });

  it("drops the oldest answers first, and never the latest", () => {
    // 4,000 characters: full above 3,000, roomy at 2,000.
    const messages = [answer(long), answer(long), answer(long)];
    dropOldToolResults(messages, 1_000);
    const [first, second, last] = lengths(messages);
    expect(first).toBeLessThan(100);
    expect(second).toBeLessThan(100);
    expect(last).toBe(1_200);
    const single = [answer("x".repeat(9_000))];
    dropOldToolResults(single, 1_000);
    expect(lengths(single)).toEqual([9_000]);
  });
});
