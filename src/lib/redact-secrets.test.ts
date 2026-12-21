import { describe, expect, it } from "vitest";

import { redactSecrets } from "./redact-secrets";

describe("redactSecrets", () => {
  it("removes GitHub tokens", () => {
    expect(redactSecrets("bad ghp_abcdefghijklmnopqrstuvwxyz0123 here")).toBe(
      "bad [redacted] here",
    );
  });

  it("removes bearer values", () => {
    expect(redactSecrets("Authorization: Bearer abc.def-123")).toBe(
      "Authorization: Bearer [redacted]",
    );
  });

  it("removes credentials in URLs", () => {
    expect(redactSecrets("GET https://user:hunter2@host.dev/x")).toBe(
      "GET https://[redacted]@host.dev/x",
    );
  });

  it("removes token-style fields", () => {
    expect(redactSecrets('{"api_key":"sk-12345","ok":1}')).toBe(
      '{"api_key":"[redacted]","ok":1}',
    );
    expect(redactSecrets("failed ?token=abc123&x=1")).toBe(
      "failed ?token=[redacted]&x=1",
    );
  });

  it("removes exact secrets but not short ones", () => {
    expect(
      redactSecrets("sent super-secret-value", ["super-secret-value"]),
    ).toBe("sent [redacted]");
    expect(redactSecrets("a b c", ["b"])).toBe("a b c");
  });

  it("leaves ordinary text alone", () => {
    expect(redactSecrets("The server had an error (500).")).toBe(
      "The server had an error (500).",
    );
  });
});
