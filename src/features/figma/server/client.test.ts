import { randomBytes } from "node:crypto";

import { beforeEach, describe, expect, it, vi } from "vitest";

const guardedFetch = vi.hoisted(() => vi.fn());
vi.mock("@/lib/net/guarded-fetch", () => ({ guardedFetch }));
vi.mock("@/lib/convex-server", () => ({ convex: {} }));

import {
  checkFigmaToken,
  downloadImage,
  FigmaError,
  readFrame,
  readImageFills,
} from "./client";

const token = randomBytes(20).toString("hex");
const link = { fileKey: "KEY", nodeId: "1:2" };
const api = vi.fn();

beforeEach(() => {
  api.mockReset();
  guardedFetch.mockReset();
  vi.stubGlobal("fetch", api);
});

const failure = async (run: Promise<unknown>) => {
  const error = await run.then(
    () => null,
    (cause: unknown) => cause,
  );
  expect(error).toBeInstanceOf(FigmaError);
  return error as FigmaError;
};

describe("Figma's API", () => {
  it("gets the token in a header, on Figma's own host", async () => {
    api.mockResolvedValue(
      Response.json({ name: "App", nodes: { "1:2": { document: {} } } }),
    );
    expect((await readFrame(token, link)).fileName).toBe("App");
    const [url, init] = api.mock.calls[0];
    expect(url.origin).toBe("https://api.figma.com");
    expect(String(url)).not.toContain(token);
    expect(init.headers["X-Figma-Token"]).toBe(token);
    expect(init.redirect).toBe("error");
  });

  it.each([
    [401, "", "bad_token"],
    [403, '{"err":"Invalid token"}', "bad_token"],
    [403, '{"err":"Invalid scope(s): x"}', "no_scope"],
    [403, '{"err":"Forbidden"}', "no_access"],
    [404, '{"err":"Not found"}', "not_found"],
    [400, '{"err":"Render timeout"}', "too_large"],
    [500, "", "unavailable"],
  ])("answers %d %s as %s", async (status, body, code) => {
    api.mockResolvedValue(new Response(body, { status }));
    const error = await failure(readFrame(token, link));
    expect(error.code).toBe(code);
    expect(error.message).not.toContain("err");
  });

  it("says when to try again", async () => {
    api.mockResolvedValue(
      new Response("", {
        status: 429,
        headers: { "retry-after": "120", "x-figma-rate-limit-type": "low" },
      }),
    );
    const error = await failure(readFrame(token, link));
    expect(error).toMatchObject({ code: "rate_limited", retryAfter: 120 });
    expect(error.message).toMatch(/Try again in 2 minutes\..*View and Collab/);
  });

  it("never repeats what fetch said, which can hold the token", async () => {
    api.mockRejectedValue(new TypeError(`bad header value ${token}`));
    const error = await failure(readFrame(token, link));
    expect(JSON.stringify([error.message, error.stack, error])).not.toContain(
      token,
    );
    expect(error.cause).toBeUndefined();
  });

  it("knows a frame that is gone, and a design that is too large", async () => {
    api.mockResolvedValueOnce(Response.json({ nodes: { "1:2": null } }));
    expect((await failure(readFrame(token, link))).code).toBe("not_found");
    api.mockResolvedValueOnce(
      new Response("{}", { headers: { "content-length": "999999999" } }),
    );
    expect((await failure(readFrame(token, link))).code).toBe("too_large");
  });

  it("takes a token without the scope of /v1/me", async () => {
    api.mockResolvedValueOnce(new Response("Invalid scope", { status: 403 }));
    await expect(checkFigmaToken(token)).resolves.toBeUndefined();
    api.mockResolvedValueOnce(new Response("Invalid token", { status: 403 }));
    expect((await failure(checkFigmaToken(token))).code).toBe("bad_token");
  });

  it("reads image fills in both shapes", async () => {
    api.mockResolvedValueOnce(Response.json({ meta: { images: { a: "x" } } }));
    expect(await readImageFills(token, "KEY")).toEqual({ a: "x" });
    api.mockResolvedValueOnce(Response.json({ images: { b: "y" } }));
    expect(await readImageFills(token, "KEY")).toEqual({ b: "y" });
  });
});

describe("downloadImage", () => {
  it.each([
    "http://s3-alpha.figma.com/a",
    "https://evil.test/a",
    "https://figma.com.evil.test/a",
    "https://amazonaws.com.evil.test/a",
    "https://ec2-1-2-3-4.compute-1.amazonaws.com/a",
    "https://user@s3-alpha.figma.com/a",
    "https://s3-alpha.figma.com:8443/a",
    "https://169.254.169.254/latest",
    "not a link",
  ])("doesn't ask %s", async (url) => {
    expect((await failure(downloadImage(url, 10))).code).toBe("unavailable");
    expect(guardedFetch).not.toHaveBeenCalled();
  });

  it.each([
    "https://s3-alpha-sig.figma.com/img/a",
    "https://figma-alpha-api.s3.us-west-2.amazonaws.com/images/a",
    "https://s3-us-west-2.amazonaws.com/figma-alpha-api/a",
  ])("downloads %s without the token", async (url) => {
    guardedFetch.mockResolvedValue(new Response("abc"));
    expect(await downloadImage(url, 10)).toHaveLength(3);
    expect(guardedFetch.mock.calls[0][1].headers).toBeUndefined();
  });

  it("stops at the size limit", async () => {
    guardedFetch.mockResolvedValue(new Response("x".repeat(20)));
    const url = "https://s3-alpha-sig.figma.com/a";
    expect((await failure(downloadImage(url, 10))).code).toBe("too_large");
  });
});
