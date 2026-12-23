import { APICallError, DownloadError, RetryError } from "ai";
import { describe, expect, it } from "vitest";

import {
  AiConfigError,
  describeAiError,
  outageReasonOf,
  retryAfterMsOf,
} from "@/lib/ai/errors";

const api = (statusCode: number | undefined, message = "x", cause?: unknown) =>
  new APICallError({
    message,
    statusCode,
    cause,
    url: "https://api.test",
    requestBodyValues: {},
  });

describe("outageReasonOf", () => {
  it.each([
    [api(500), "unavailable"],
    [api(503), "unavailable"],
    [api(503, "The model is overloaded"), "overloaded"],
    [api(529), "overloaded"],
    [api(429), "rate_limit"],
    [api(429, "You exceeded your current quota, check billing"), "rate_limit"],
    [api(429, "insufficient_quota"), "no_credit"],
    [api(402), "no_credit"],
    [api(400, "Your credit balance is too low"), "no_credit"],
    [api(undefined, "x", { code: "ECONNREFUSED" }), "unavailable"],
    // In the middle of a stream.
    [{ statusCode: 529, type: "overloaded_error", message: "" }, "overloaded"],
    [{ code: 502, message: "Provider returned error" }, "unavailable"],
    [
      new TypeError("terminated", { cause: { code: "UND_ERR_SOCKET" } }),
      "unavailable",
    ],
    [
      new RetryError({
        message: "x",
        reason: "maxRetriesExceeded",
        errors: [api(500)],
      }),
      "unavailable",
    ],
  ])("switches for %s", (error, reason) => {
    expect(outageReasonOf(error)).toBe(reason);
  });

  it.each([
    api(400),
    api(400, "Blocked by our content policy"),
    api(400, "too many tokens for the context"),
    api(401),
    api(403),
    api(404),
    api(500, "phi3 does not support tools"),
    new AiConfigError("Add an OpenAI key."),
    new DownloadError({ url: "https://files.test", statusCode: 500 }),
    new Error("Something in Flint"),
    null,
  ])("doesn't for %s", (error) => {
    expect(outageReasonOf(error)).toBeNull();
  });
});

describe("retryAfterMsOf", () => {
  const limited = (responseHeaders: Record<string, string>) =>
    new APICallError({
      message: "x",
      statusCode: 429,
      responseHeaders,
      url: "https://api.test",
      requestBodyValues: {},
    });

  it.each([
    [{ "retry-after": "20" }, 20_000],
    [{ "retry-after-ms": "250", "retry-after": "20" }, 250],
    [{}, undefined],
    [{ "retry-after": "soon" }, undefined],
  ])("reads %o", (headers, ms) => {
    expect(retryAfterMsOf(limited(headers))).toBe(ms);
  });

  it("reads a date", () => {
    const at = new Date(Date.now() + 30_000).toUTCString();
    const ms = retryAfterMsOf(limited({ "retry-after": at }))!;
    expect(ms).toBeGreaterThan(28_000);
    expect(ms).toBeLessThanOrEqual(30_000);
  });
});

it("describes an error sent in the middle of a stream", () => {
  expect(
    describeAiError({ statusCode: 529, message: "" }, "anthropic"),
  ).toEqual({
    status: 502,
    message: "Claude is having trouble right now. Try again shortly.",
  });
});
