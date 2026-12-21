import { describe, expect, it } from "vitest";

import { checkMcpUrl, describeMcpError } from "./client";

describe("describeMcpError", () => {
  it("explains common statuses", () => {
    expect(describeMcpError(new Error("HTTP 401: nope"))).toMatch(/refused/);
    expect(describeMcpError(new Error("fetch failed"))).toMatch(/reach/);
  });

  it("removes header values and token shapes from unexpected messages", () => {
    const message = describeMcpError(
      new Error("weird failure with s3cr3t-token-value and Bearer abc123"),
      ["s3cr3t-token-value"],
    );
    expect(message).not.toContain("s3cr3t-token-value");
    expect(message).not.toContain("abc123");
  });

  it("clips long messages", () => {
    expect(
      describeMcpError(new Error("x".repeat(1000))).length,
    ).toBeLessThanOrEqual(300);
  });
});

describe("checkMcpUrl", () => {
  it("rejects credentials in the URL and non-http schemes", async () => {
    expect((await checkMcpUrl("https://u:p@example.com/mcp")).ok).toBe(false);
    expect((await checkMcpUrl("ftp://example.com")).ok).toBe(false);
    expect((await checkMcpUrl("nope")).ok).toBe(false);
  });
});
