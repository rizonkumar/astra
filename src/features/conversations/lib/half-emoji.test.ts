import { describe, expect, it, vi } from "vitest";

import {
  failureTail,
  feedbackPrompt,
  type PullComment,
} from "@/features/branches/lib/pull-feedback";
import { describeCodeCheck } from "@/features/intellisense/lib/code-checker";
import { describeLintErrors } from "@/features/lint/lib/lint-changes";
import { summarizeArgs } from "@/features/mcp/lib/toolset";
import { snippetAt } from "@/features/pull-review/lib/patch";
import { head, tail } from "@/lib/ai/prompts";

import { truncate } from "../inngest/tool-kit";
import { coerceToSchema } from "../inngest/tool-repair";
import { toSnippet } from "./context-files";
import { describeHelperReport } from "./helpers";

vi.mock("server-only", () => ({}));

const isWhole = (value: unknown) => !/\\ud[89a-f]/i.test(JSON.stringify(value));

/** Convex and the model providers refuse a request with half an emoji in it. */
describe("text cut for the model or the work log", () => {
  it.each(["", "a"].map((start) => start + "🎉".repeat(50_000)))(
    "never ends in half an emoji",
    (text) => {
      expect(isWhole(truncate(text, 1_001))).toBe(true);
      expect(isWhole(head(text, 1_001))).toBe(true);
      expect(isWhole(tail(text, 1_001))).toBe(true);
      expect(isWhole(snippetAt(`@@ -0,0 +1 @@\n+${text}`, 1))).toBe(true);
      expect(isWhole(summarizeArgs({ text }))).toBe(true);
      expect(isWhole(summarizeArgs({ a: 1, b: { text } }))).toBe(true);
      const at = { path: "a.ts", line: 1, column: 1 };
      const code = { fileName: "a.ts", fromLine: 1, toLine: 1, code: text };
      expect(isWhole(toSnippet(code))).toBe(true);
      expect(isWhole(failureTail(text, 1_001))).toBe(true);
      const comment = { author: "x", body: text, replies: [] };
      const comments = Array<PullComment>(9).fill(comment as never);
      expect(isWhole(feedbackPrompt({ number: 1 }, [], comments))).toBe(true);
      const lint = { ...at, message: text, rule: "r" };
      expect(isWhole(describeLintErrors([lint]))).toBe(true);
      const errors = [{ ...at, message: text, code: 1 }];
      expect(
        isWhole(describeCodeCheck({ errors, typed: true, complete: true })),
      ).toBe(true);
      expect(isWhole(describeHelperReport("Party", text, []))).toBe(true);
      expect(
        isWhole(
          coerceToSchema(
            { title: text },
            {
              type: "object",
              properties: { title: { type: "string", maxLength: 101 } },
            },
            new Set(["title"]),
          ),
        ),
      ).toBe(true);
    },
  );
});
