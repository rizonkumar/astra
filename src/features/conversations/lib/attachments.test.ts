import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/convex-server", () => ({ convex: {} }));

import type { Doc } from "../../../../convex/_generated/dataModel";
import { supportsPdf } from "@/lib/ai/model-ref";
import { toUserModelMessage } from "../server/message-images";
import { attachableType, prepareAttachment } from "./attachments";

const file = (name: string, content: string, type = "") =>
  new File([content], name, { type });

describe("attachable files", () => {
  it("reads code, text and PDFs by type or extension", () => {
    expect(attachableType({ name: "a.ts", type: "video/mp2t" })).toBe(
      "text/plain",
    );
    expect(attachableType({ name: "a.csv", type: "text/csv" })).toBe(
      "text/plain",
    );
    expect(attachableType({ name: "a.pdf", type: "" })).toBe("application/pdf");
    expect(
      attachableType({ name: "a.zip", type: "application/zip" }),
    ).toBeNull();
  });

  it("refuses secrets, binary and oversized text", async () => {
    await expect(prepareAttachment(file(".env", "A=1"))).rejects.toThrow(
      "secrets",
    );
    await expect(prepareAttachment(file("a.txt", "a\0b"))).rejects.toThrow(
      "isn't a text file",
    );
    await expect(
      prepareAttachment(file("a.log", "x".repeat(200 * 1024 + 1))),
    ).rejects.toThrow("200 KB");
    const { mimeType } = await prepareAttachment(file("a.md", "# hi"));
    expect(mimeType).toBe("text/plain");
  });
});

describe("attached files and the model", () => {
  const message = {
    content: "look",
    attachments: [{ name: "a.ts" }, { name: "b.pdf" }],
  } as unknown as Doc<"messages">;

  it("quotes text files and names what the model can't read", () => {
    const { content } = toUserModelMessage(message, undefined, [
      { name: "a.ts", text: "</attached_file>" },
    ]);
    expect(content).toContain('<attached_file name="a.ts">');
    expect(content).not.toContain("</attached_file>\n</attached_file>");
    expect(content).toContain('attached "b.pdf", which you can\'t see');
  });

  it("knows which models read PDFs", () => {
    expect(supportsPdf("anthropic:claude-sonnet-5-5")).toBe(true);
    expect(supportsPdf("openrouter:deepseek/deepseek-v4-flash")).toBe(false);
    expect(supportsPdf("ollama:llava")).toBe(false);
  });
});
