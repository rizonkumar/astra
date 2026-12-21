/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";

/**
 * Functions that take an `internalKey` are public to Convex (the server's
 * HTTP client can only call public ones), so each must check it itself. This
 * catches a new endpoint that declares the argument but forgets the check.
 */
const sources = import.meta.glob("../../convex/*.ts", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

describe("internalKey functions", () => {
  it("validate the key inside the handler", () => {
    const missing: string[] = [];
    for (const [file, source] of Object.entries(sources)) {
      const blocks = source.split(/\nexport const /).slice(1);
      for (const block of blocks) {
        const name = block.slice(0, block.indexOf(" "));
        if (!/\binternalKey\b/.test(block)) continue;
        if (!/validateInternalKey\(/.test(block)) {
          missing.push(`${file.split("/").pop()}: ${name}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });
});
