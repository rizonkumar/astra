import { describe, expect, it } from "vitest";

import { isStoredContent } from "./repo";

describe("isStoredContent", () => {
  it("keeps UTF-8 as text", async () => {
    expect(await isStoredContent(Buffer.from("café → ✓\n"))).toBe(false);
    expect(await isStoredContent(Buffer.from(""))).toBe(false);
  });

  it("stores text in other encodings as it is: reading it as UTF-8 would lose letters", async () => {
    const latin = Buffer.from(
      `// ${"plain words ".repeat(20)}café\n`,
      "latin1",
    );
    expect(await isStoredContent(latin)).toBe(true);
    const utf16 = Buffer.from("\uFEFFName,Städte\n", "utf16le");
    expect(await isStoredContent(utf16)).toBe(true);
  });
});
