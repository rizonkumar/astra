import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const dns = vi.hoisted(() => ({ lookup: vi.fn() }));
vi.mock("node:dns/promises", () => ({ lookup: dns.lookup }));

const { resolveOllamaBaseUrl, localOllamaMemoryBudget } =
  await import("@/lib/ai/ollama");

beforeEach(() => {
  vi.stubEnv("OLLAMA_BASE_URL", "");
  dns.lookup.mockReset();
  dns.lookup.mockResolvedValue([{ address: "93.184.216.34", family: 4 }]);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("resolveOllamaBaseUrl", () => {
  it("uses the server's own URL when the user gave none", async () => {
    expect(await resolveOllamaBaseUrl()).toEqual({
      baseUrl: "http://localhost:11434",
      allowed: true,
    });
  });

  it("allows local Ollama URLs outside production", async () => {
    vi.stubEnv("NODE_ENV", "development");
    expect(
      (await resolveOllamaBaseUrl("http://127.0.0.1:11434/")).allowed,
    ).toBe(true);
  });

  describe("in production", () => {
    beforeEach(() => vi.stubEnv("NODE_ENV", "production"));

    it("refuses private, loopback, metadata and special-use targets", async () => {
      for (const url of [
        "http://127.0.0.1:11434",
        "http://localhost:11435",
        "http://localhost.:11434",
        "http://service.internal.:11434",
        "http://[::1]:11434",
        "http://10.0.0.5",
        "http://169.254.169.254/latest",
        "http://198.18.0.1",
        "http://[64:ff9b::7f00:1]",
        "http://[2002:7f00:1::1]",
      ]) {
        expect((await resolveOllamaBaseUrl(url)).allowed, url).toBe(false);
      }
    });

    it("refuses a name that resolves to a private address", async () => {
      dns.lookup.mockResolvedValue([{ address: "10.1.2.3", family: 4 }]);
      expect(
        (await resolveOllamaBaseUrl("https://sneaky.example")).allowed,
      ).toBe(false);
    });

    it("refuses other schemes and unparseable URLs", async () => {
      expect((await resolveOllamaBaseUrl("ftp://example.com")).allowed).toBe(
        false,
      );
      expect((await resolveOllamaBaseUrl("not a url")).allowed).toBe(false);
    });

    it("allows a public host and strips the trailing slash", async () => {
      expect(await resolveOllamaBaseUrl("https://ollama.example.com/")).toEqual(
        { baseUrl: "https://ollama.example.com", allowed: true },
      );
    });
  });
});

describe("localOllamaMemoryBudget", () => {
  it("applies to loopback in any case or form, not to remote hosts", () => {
    for (const url of [
      "http://localhost:11434",
      "http://LOCALHOST:11434",
      "http://127.0.0.2:11434",
      "http://[::1]:11434",
    ]) {
      expect(localOllamaMemoryBudget(url), url).toBeGreaterThan(0);
    }
    expect(
      localOllamaMemoryBudget("https://ollama.example.com"),
    ).toBeUndefined();
    expect(localOllamaMemoryBudget("garbage")).toBeUndefined();
  });
});
