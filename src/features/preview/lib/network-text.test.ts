import { describe, expect, it } from "vitest";

import {
  applyUpdates,
  isFailedRequest,
  MAX_KEPT_CHARS,
  type NetworkRequest,
} from "../store/use-network-store";
import {
  describeRequest,
  filterRequests,
  readableText,
  shortUrl,
  toCurl,
  typeLabel,
} from "./network-text";
import type { NetworkUpdate } from "./page-data";
import { hideInBody, hideInHeader, hideInUrl } from "./secret-values";

const APP = "https://abc--5173--x.local.test";

const start = (
  patch: Partial<Extract<NetworkUpdate, { phase: "start" }>> = {},
): NetworkUpdate => ({
  id: 1,
  phase: "start",
  via: "fetch",
  method: "GET",
  url: `${APP}/api/notes`,
  headers: [],
  body: { kind: "none" },
  ...patch,
});
const answer = (
  patch: Partial<Extract<NetworkUpdate, { phase: "response" }>> = {},
): NetworkUpdate => ({
  id: 1,
  phase: "response",
  status: 200,
  statusText: "OK",
  headers: [["content-type", "application/json; charset=utf-8"]],
  redirectedTo: null,
  body: { kind: "unread" },
  ...patch,
});
const only = (...updates: NetworkUpdate[]): NetworkRequest =>
  applyUpdates([], updates)[0];

describe("secrets", () => {
  it("hides what signs a request in, and keeps the rest", () => {
    expect(hideInHeader(["Authorization", "Bearer abc.def"])).toEqual([
      "Authorization",
      "Bearer [hidden]",
    ]);
    for (const name of [
      "Cookie",
      "set-cookie",
      "apikey",
      "X-Api-Key",
      "X-CSRF-Token",
    ]) {
      expect(hideInHeader([name, "s3cret"])[1]).toBe("[hidden]");
    }
    expect(hideInHeader(["Accept", "text/html"])[1]).toBe("text/html");
  });

  it("hides them in addresses", () => {
    expect(
      hideInUrl("https://me:pw@x.test/a?key=AIza&page=2&access_token=t#id=1"),
    ).toBe(
      "https://[hidden]@x.test/a?key=[hidden]&page=2&access_token=[hidden]#id=1",
    );
    expect(hideInUrl("https://x.test/?nextPageToken=abc")).toContain("abc");
  });

  it("hides them in JSON and forms without breaking either", () => {
    const body = hideInBody(
      '{"user":"a","password":"p\\"q","pin":1,"refreshToken":"r","token":null,"tokens":5}',
    );
    expect(JSON.parse(body)).toEqual({
      user: "a",
      password: "[hidden]",
      pin: 1,
      refreshToken: "[hidden]",
      token: null,
      tokens: 5,
    });
    expect(hideInBody('{"a":1,"password":"half of i')).not.toContain("half");
    expect(hideInBody("name=a&password=b")).toBe("name=a&password=[hidden]");
  });

  it("are gone before a request is kept", () => {
    const request = only(
      start({
        headers: [["authorization", "Bearer topsecret"]],
        body: {
          kind: "form",
          fields: [{ name: "password", value: "topsecret", file: false }],
        },
      }),
      answer({ headers: [["set-cookie", "topsecret"]] }),
      {
        id: 1,
        phase: "body",
        body: { kind: "text", text: '{"token":"topsecret"}', truncated: false },
      },
    );
    expect(JSON.stringify(request)).not.toContain("topsecret");
    expect(toCurl(request, APP) + describeRequest(request, APP)).not.toContain(
      "topsecret",
    );
  });
});

describe("the list", () => {
  it("ignores news of a request that was cleared", () => {
    expect(applyUpdates([], [answer()])).toEqual([]);
  });

  it("lets go of old bodies, not of the requests", () => {
    const updates = Array.from({ length: 100 }, (_, index) => [
      start({ id: index + 1 }),
      answer({ id: index + 1 }),
      {
        id: index + 1,
        phase: "body" as const,
        body: {
          kind: "text" as const,
          text: "x".repeat(100_000),
          truncated: true,
        },
      },
    ]).flat();
    const kept = applyUpdates([], updates);
    expect(kept).toHaveLength(100);
    expect(kept[0].responseBody.kind).toBe("large");
    expect(kept.at(-1)?.responseBody.kind).toBe("text");
    const chars = kept.reduce(
      (sum, { responseBody }) =>
        sum + (responseBody.kind === "text" ? responseBody.text.length : 0),
      0,
    );
    expect(chars).toBeLessThanOrEqual(MAX_KEPT_CHARS);
  });

  it("filters by words and by failure", () => {
    const list = applyUpdates(
      [],
      [
        start(),
        answer(),
        start({ id: 2, method: "POST" }),
        answer({ id: 2, status: 500, statusText: "" }),
        start({ id: 3, url: "https://other.test/x" }),
        { id: 3, phase: "failed", durationMs: 1, aborted: false, error: "" },
        start({ id: 4 }),
        { id: 4, phase: "failed", durationMs: 1, aborted: true, error: "" },
      ],
    );
    const ids = (text: string, failedOnly = false) =>
      filterRequests(list, text, failedOnly, isFailedRequest).map(
        ({ id }) => id,
      );
    expect(ids("")).toEqual([1, 2, 3, 4]);
    expect(ids("post notes")).toEqual([2]);
    expect(ids("json")).toEqual([1, 2]);
    expect(ids("", true)).toEqual([2, 3]);
  });
});

describe("text", () => {
  it("names types and shortens the app's own addresses", () => {
    expect(typeLabel(only(start(), answer()))).toBe("JSON");
    expect(typeLabel(only(start()))).toBeNull();
    expect(shortUrl(`${APP}/a?b=1`, APP)).toBe("/a?b=1");
    expect(shortUrl("https://x.test/a", APP)).toBe("x.test/a");
  });

  it("sets out JSON and leaves other text alone", () => {
    expect(readableText('{"a":[1]}').text).toBe('{\n  "a": [\n    1\n  ]\n}');
    expect(readableText('{"a":[1').text).toBe('{"a":[1');
  });

  it("writes a command that a shell takes as it was meant", () => {
    const request = only(
      start({
        method: "POST",
        headers: [
          ["content-type", "application/json"],
          ["content-length", "9"],
        ],
        body: { kind: "text", text: `{"a":"it's"}`, truncated: false },
      }),
    );
    expect(toCurl(request, APP)).toBe(
      [
        "curl 'http://localhost:5173/api/notes'",
        "-H 'content-type: application/json'",
        `--data-raw '{"a":"it'\\''s"}'`,
      ].join(" \\\n  "),
    );
  });

  it("tells the agent what was sent and what came back, within limits", () => {
    const request = only(
      start(),
      answer({ status: 500, statusText: "Internal Server Error" }),
      {
        id: 1,
        phase: "body",
        body: {
          kind: "text",
          text: JSON.stringify(Array.from({ length: 500 }, (_, i) => i)),
          truncated: false,
        },
      },
    );
    const text = describeRequest(request, APP);
    expect(text).toContain("GET /api/notes (fetch");
    expect(text).toContain("Result: 500 Internal Server Error");
    expect(text.split("\n").length).toBeLessThan(120);
    expect(text).toMatch(/…$/);
  });
});
