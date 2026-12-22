import { ConvexError } from "convex/values";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@clerk/nextjs/server", () => ({ auth: vi.fn() }));
vi.mock("next/headers", () => ({ headers: vi.fn() }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));

const Sentry = await import("@sentry/nextjs");
const { createRateLimiter } = await import("@/lib/api/rate-limit");
const { HttpError, handleRoute } = await import("@/lib/api/route");

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const post = (headers: Record<string, string> = {}) =>
  new Request("https://flint.test/api/x", { method: "POST", headers });

const ok = handleRoute<[Request]>("test", async () =>
  Response.json({ ok: true }),
);

describe("handleRoute", () => {
  it("turns an HttpError into its status, headers included", async () => {
    const route = handleRoute<[Request]>("test", async () => {
      throw new HttpError(429, "Slow down", { "Retry-After": "7" });
    });
    const response = await route(post());
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("7");
    expect(await response.json()).toEqual({ error: "Slow down" });
  });

  it("hides unexpected errors behind a generic 500 and reports them", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const route = handleRoute<[Request]>("boom", async () => {
      throw new Error("db password is hunter2");
    });
    const response = await route(post());
    expect(response.status).toBe(500);
    expect(JSON.stringify(await response.json())).not.toContain("hunter2");
    expect(Sentry.captureException).toHaveBeenCalledWith(expect.any(Error), {
      tags: { route: "boom" },
    });
  });

  it("answers a malformed Convex argument with a 400, not a 500", async () => {
    const route = handleRoute<[Request]>("ids", async () => {
      throw new Error(
        "[Request ID: x] Server Error\nArgumentValidationError: Value does not match validator.",
      );
    });
    expect((await route(post())).status).toBe(400);
  });

  it("passes on what a Convex function tells the user", async () => {
    const route = handleRoute<[Request]>("busy", async () => {
      throw new ConvexError("This reply is already running");
    });
    const response = await route(post());
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: "This reply is already running",
    });
  });

  it("keeps authenticated responses out of shared caches unless the route chose", async () => {
    expect((await ok(post())).headers.get("Cache-Control")).toBe(
      "private, no-store",
    );
    const cached = handleRoute<[Request]>("c", async () =>
      Response.json({}, { headers: { "Cache-Control": "max-age=60" } }),
    );
    expect((await cached(post())).headers.get("Cache-Control")).toBe(
      "max-age=60",
    );
  });

  describe("same-origin check on mutating requests", () => {
    it("allows same-origin browser requests and header-less clients", async () => {
      expect(
        (await ok(post({ origin: "https://flint.test", host: "flint.test" })))
          .status,
      ).toBe(200);
      expect((await ok(post({ "sec-fetch-site": "same-origin" }))).status).toBe(
        200,
      );
      expect((await ok(post())).status).toBe(200);
    });

    it("uses the first x-forwarded-host and ignores host case", async () => {
      expect(
        (
          await ok(
            post({
              origin: "https://flint.test",
              "x-forwarded-host": "Flint.test, proxy.internal",
              host: "proxy.internal",
            }),
          )
        ).status,
      ).toBe(200);
      expect(
        (
          await ok(
            post({
              origin: "https://flint.test",
              "x-forwarded-host": "evil.test, flint.test",
            }),
          )
        ).status,
      ).toBe(403);
    });

    it("refuses cross-site and cross-origin requests", async () => {
      expect((await ok(post({ "sec-fetch-site": "cross-site" }))).status).toBe(
        403,
      );
      expect(
        (await ok(post({ origin: "https://evil.test", host: "flint.test" })))
          .status,
      ).toBe(403);
      expect(
        (await ok(post({ origin: "null", host: "flint.test" }))).status,
      ).toBe(403);
    });

    it("does not apply to GET", async () => {
      const get = new Request("https://flint.test/api/x", {
        headers: { "sec-fetch-site": "cross-site" },
      });
      expect((await ok(get)).status).toBe(200);
    });
  });
});

describe("createRateLimiter", () => {
  it("blocks over the limit with a Retry-After header, then recovers", () => {
    vi.useFakeTimers();
    const limit = createRateLimiter({ limit: 2, windowMs: 10_000 });
    limit("u");
    limit("u");
    let error: unknown;
    try {
      limit("u");
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(HttpError);
    expect((error as InstanceType<typeof HttpError>).status).toBe(429);
    expect((error as InstanceType<typeof HttpError>).headers).toEqual({
      "Retry-After": "10",
    });
    limit("other");
    vi.advanceTimersByTime(10_001);
    expect(() => limit("u")).not.toThrow();
  });
});
