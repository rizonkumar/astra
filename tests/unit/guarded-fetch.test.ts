import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Make `rebind.test` resolve to loopback, as a DNS-rebinding attacker's name
 * would at connect time. Everything else resolves through the real resolver.
 */
const lookupOptions: unknown[] = [];

vi.mock("node:dns", async (importOriginal) => {
  const real = await importOriginal<typeof import("node:dns")>();
  return {
    ...real,
    lookup: (
      hostname: string,
      options: unknown,
      callback: (...args: unknown[]) => void,
    ) => {
      if (hostname === "family.test") {
        lookupOptions.push(options);
        return callback(null, [{ address: "93.184.216.34", family: 4 }]);
      }
      return hostname === "rebind.test"
        ? callback(null, [{ address: "127.0.0.1", family: 4 }])
        : (real.lookup as (...args: unknown[]) => void)(
            hostname,
            options,
            callback,
          );
    },
  };
});

const { guardedFetch, guardedLookup } = await import("@/lib/net/guarded-fetch");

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

  it("resolves with the requested address family", () => {
    lookupOptions.length = 0;
    const answers: unknown[][] = [];
    guardedLookup("family.test", { family: 4 }, ((...args: unknown[]) =>
      answers.push(args)) as never);
    guardedLookup("family.test", { family: 4, all: true }, ((
      ...args: unknown[]
    ) => answers.push(args)) as never);
    expect(lookupOptions).toEqual([
      { all: true, family: 4 },
      { all: true, family: 4 },
    ]);
    expect(answers[0]).toEqual([null, "93.184.216.34", 4]);
    expect(answers[1]).toEqual([
      null,
      [{ address: "93.184.216.34", family: 4 }],
    ]);
  });
});
