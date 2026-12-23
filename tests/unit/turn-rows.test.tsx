import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import {
  ModelName,
  ModelSwitchRow,
  WorkingRow,
} from "@/features/conversations/components/turn-rows";

vi.mock("@/features/agent/hooks/use-now", () => ({ useNow: () => 13_000 }));

const LONG = "ollama:hf.co/unsloth/Qwen3-Coder-30B-A3B-Instruct-GGUF:Q4_K_M";
const FULL = "hf.co/unsloth/Qwen3-Coder-30B-A3B-Instruct-GGUF:Q4_K_M";

/** What the eye reads: no tags, and no words for screen readers only. */
const seen = (html: string) =>
  html
    .replace(/<span class="sr-only">[^<]*<\/span>/g, "")
    .replace(/<[^>]+>/g, "");

describe("WorkingRow", () => {
  it("puts one plain space between the label and the time", () => {
    const html = renderToStaticMarkup(
      <WorkingRow
        startedAt={10_000}
        label={
          <>
            <ModelName modelRef={LONG} /> isn&apos;t answering, trying again
          </>
        }
      />,
    );
    expect(seen(html)).toBe(
      "Qwen3-Coder-30B-A3B-…GGUF:Q4_K_M isn&#x27;t answering, trying again for 3s",
    );
    // The space is text, not a flex gap on top of one.
    expect(html).toMatch(/^<p class="(?![^"]*\bflex\b)[^"]*">/);
  });
});

describe("ModelSwitchRow", () => {
  it("shortens long names to the eye only", () => {
    const html = renderToStaticMarkup(
      <ModelSwitchRow
        modelSwitch={{
          from: LONG,
          to: "openai:gpt-5.4",
          reason: "unavailable",
        }}
      />,
    );
    expect(seen(html)).toMatch(
      /^Switched from Qwen3-Coder-30B-A3B-…GGUF:Q4_K_M to [^.…]+[\d.]* ?[^…]*\. Ollama wasn/,
    );
    expect(html).toContain(`title="${FULL}"`);
    expect(html).toContain(`<span class="sr-only">${FULL}</span>`);
  });
});
