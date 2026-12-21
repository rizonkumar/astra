import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Make `rebind.test` resolve to loopback, as a DNS-rebinding attacker's name
 * would at connect time. Everything else resolves through the real resolver.
 */
vi.mock("node:dns", async (importOriginal) => {
  const real = await importOriginal<typeof import("node:dns")>();
  return {
    ...real,
    lookup: (
      hostname: string,
      options: unknown,
      callback: (...args: unknown[]) => void,
    ) =>
      hostname === "rebind.test"
        ? callback(null, [{ address: "127.0.0.1", family: 4 }])
        : (real.lookup as (...args: unknown[]) => void)(
            hostname,
            options,
            callback,
          ),
  };
});

const { guardedFetch } = await import("@/lib/net/guarded-fetch");

let server: Server;
let port: number;
let hits = 0;

beforeAll(async () => {
  server = createServer((_request, response) => {
    hits++;
    response.end("secret");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;
});

afterAll(() => {
  server.close();
});

describe("guardedFetch", () => {
  it("refuses a private IP literal without connecting", async () => {
    await expect(guardedFetch(`http://127.0.0.1:${port}/`)).rejects.toThrow(
      /private address/,
    );
    await expect(guardedFetch(`http://[::1]:${port}/`)).rejects.toThrow(
      /private address/,
    );
    expect(hits).toBe(0);
  });

  it("refuses localhost names without connecting", async () => {
    await expect(guardedFetch(`http://localhost:${port}/`)).rejects.toThrow(
      /private address/,
    );
    await expect(guardedFetch(`http://app.localhost:${port}/`)).rejects.toThrow(
      /private address/,
    );
    expect(hits).toBe(0);
  });

  it("refuses a public-looking name whose DNS answer is private at connect time", async () => {
    await expect(guardedFetch(`http://rebind.test:${port}/`)).rejects.toThrow(
      /private address/,
    );
    expect(hits).toBe(0);
  });

  it("refuses other protocols", async () => {
    await expect(guardedFetch("file:///etc/passwd")).rejects.toThrow(
      /unsupported protocol/,
    );
  });
});
