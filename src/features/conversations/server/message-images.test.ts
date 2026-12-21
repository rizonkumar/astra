import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/convex-server", () => ({ convex: {} }));

const { readCapped } = await import("./message-images");

const responseOf = (bytes: number, headers: HeadersInit = {}) =>
  new Response(new Uint8Array(bytes), { headers });

describe("readCapped", () => {
  it("returns a body within the cap", async () => {
    const body = await readCapped(responseOf(10), 100, "a.png");
    expect(body.byteLength).toBe(10);
  });

  it("refuses a declared length over the cap", async () => {
    await expect(
      readCapped(responseOf(10, { "content-length": "1000" }), 100, "a.png"),
    ).rejects.toThrow("too large");
  });

  it("refuses a streamed body over the cap when no length is declared", async () => {
    await expect(readCapped(responseOf(500), 100, "a.png")).rejects.toThrow(
      "too large",
    );
  });
});
