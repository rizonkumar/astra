import { afterEach, describe, expect, it, vi } from "vitest";

import { applyUpdates } from "../store/use-network-store";
import { NETWORK_SCRIPT } from "./network-script";
import type { NetworkUpdate } from "./page-data";
import { parsePreviewMessage } from "./preview-messages";
import { PREVIEW_SOURCE } from "./preview-script";

const APP = "https://app--5173--x.webcontainer.test";

const native = {
  clone: Response.prototype.clone,
  json: Response.prototype.json,
  text: Response.prototype.text,
  blob: Response.prototype.blob,
  arrayBuffer: Response.prototype.arrayBuffer,
};

/** The script in a page whose server answers with `answer`. */
const page = (
  answer: (input: unknown, init?: RequestInit) => Promise<Response>,
) => {
  const updates: NetworkUpdate[] = [];
  const logged: string[] = [];
  const window = {
    fetch: vi.fn(answer),
    Response,
    Request,
    ReadableStream,
    XMLHttpRequest: undefined as unknown,
  };
  const load = (XMLHttpRequest?: unknown) => {
    window.XMLHttpRequest = XMLHttpRequest;
    new Function(
      "window",
      "location",
      "document",
      "send",
      "log",
      "clip",
      "nativeTimeout",
      "hotUpdate",
      NETWORK_SCRIPT,
    )(
      window,
      new URL(APP),
      { baseURI: `${APP}/` },
      (message: object) => {
        const parsed = parsePreviewMessage({
          source: PREVIEW_SOURCE,
          ...message,
        });
        if (parsed?.type !== "network") throw new Error("Refused by Flint");
        updates.push(...parsed.updates);
      },
      (_: string, text: string) => logged.push(text),
      (text: string, max: number) => text.slice(0, max),
      setTimeout,
      () => undefined,
    );
  };
  load();
  return {
    window,
    load,
    logged,
    updates,
    fetch: (input: unknown, init?: RequestInit) =>
      (
        window.fetch as (
          input: unknown,
          init?: RequestInit,
        ) => Promise<Response>
      )(input, init),
    /** What Flint has once everything was sent. */
    seen: async (ms = 700) => {
      await new Promise((resolve) => setTimeout(resolve, ms));
      return applyUpdates([], updates);
    },
  };
};

afterEach(() => {
  Object.assign(Response.prototype, native);
});

const json = (value: unknown, init?: ResponseInit) =>
  Response.json(value, init);

describe("fetch", () => {
  it("reports what was sent and what the app read", async () => {
    const app = page(async () => json({ id: 1 }, { status: 201 }));
    const response = await app.fetch("/api/notes?tag=a", {
      method: "post",
      headers: { "Content-Type": "application/json", "X-Page": "2" },
      body: '{"title":"One"}',
    });
    expect(await response.json()).toEqual({ id: 1 });
    const [request] = await app.seen();
    expect(request).toMatchObject({
      method: "POST",
      url: `${APP}/api/notes?tag=a`,
      status: 201,
      state: "done",
      requestBody: { kind: "text", text: '{"title":"One"}' },
      responseBody: { kind: "text", text: '{"id":1}', truncated: false },
      size: 8,
    });
    expect(request.requestHeaders).toContainEqual(["x-page", "2"]);
  });

  it("gives the app the very same promise and response", async () => {
    const answer = json({});
    const promise = Promise.resolve(answer);
    const app = page(() => promise);
    expect(app.fetch("/a")).toBe(promise);
    expect(await app.fetch("/a")).toBe(answer);
    expect(answer.bodyUsed).toBe(false);
  });

  it("doesn't read a stream, and lets the app stop it", async () => {
    const cancelled = vi.fn();
    const pulled = vi.fn();
    const stream = (type: string) =>
      new Response(
        new ReadableStream(
          { pull: pulled, cancel: cancelled },
          { highWaterMark: 0 },
        ),
        { headers: { "Content-Type": type } },
      );
    const types = ["text/event-stream", "text/plain; charset=utf-8"];
    const app = page(async () => stream(types.shift()!));
    for (const path of ["/events", "/chat"]) {
      const response = await app.fetch(path);
      const reader = response.body!.getReader();
      void reader.read();
      await reader.cancel("enough");
    }
    expect(cancelled).toHaveBeenCalledTimes(2);
    expect(pulled).toHaveBeenCalledTimes(2);
    const [events, chat] = await app.seen();
    expect(events.responseBody.kind).toBe("stream");
    expect(chat.responseBody.kind).toBe("unread");
  });

  it("keeps only the start of a long body and gives the app all of it", async () => {
    const long = "x".repeat(250_000);
    const app = page(async () => json(long));
    const response = await app.fetch("/long");
    expect(await response.json()).toHaveLength(250_000);
    const [{ responseBody }] = await app.seen();
    expect(responseBody).toMatchObject({ kind: "text", truncated: true });
    expect(responseBody.kind === "text" && responseBody.text.length).toBe(
      100_000,
    );
  });

  it("copies the text of a failure the app doesn't read", async () => {
    const app = page(async () =>
      json({ error: "No such note" }, { status: 404 }),
    );
    const response = await app.fetch("/api/notes/9");
    const [request] = await app.seen(1_000);
    expect(request.responseBody).toMatchObject({
      text: '{"error":"No such note"}',
    });
    // Still there for the app.
    expect(await response.json()).toEqual({ error: "No such note" });
    expect(app.logged).toEqual(["GET /api/notes/9 404"]);
  });

  it("shows text that isn't the JSON the app expected", async () => {
    const app = page(async () => new Response("<h1>Oops</h1>"));
    const response = await app.fetch("/api");
    await expect(response.json()).rejects.toThrow(SyntaxError);
    const [request] = await app.seen();
    expect(request.state).toBe("done");
    expect(request.responseBody).toMatchObject({ text: "<h1>Oops</h1>" });
  });

  it("tells a stopped request from a failed one", async () => {
    const app = page(async (_, init) => {
      if (init?.signal) throw init.signal.reason;
      throw new TypeError("Failed to fetch");
    });
    const signal = AbortSignal.abort("changed my mind");
    await expect(app.fetch("/a", { signal })).rejects.toBe("changed my mind");
    await expect(app.fetch("/b")).rejects.toThrow("Failed to fetch");
    const [stopped, failed] = await app.seen();
    expect(stopped.state).toBe("aborted");
    expect(failed).toMatchObject({ state: "failed", error: "Failed to fetch" });
  });

  it("handles answers the browser hides, and ones with nothing in them", async () => {
    const opaque = Object.defineProperties(new Response(null), {
      type: { value: "opaque" },
      status: { value: 0 },
    });
    const answers = [opaque, new Response(null, { status: 204 })];
    const app = page(async () => answers.shift()!);
    await app.fetch("https://other.test/pixel");
    await app.fetch("/empty");
    const [hidden, empty] = await app.seen();
    expect(hidden).toMatchObject({
      status: 0,
      state: "done",
      responseBody: { kind: "opaque" },
    });
    expect(empty).toMatchObject({
      status: 204,
      responseBody: { kind: "none" },
    });
  });

  it("reads the body of a Request and still sends it", async () => {
    let sent = "";
    const app = page(async (input) => {
      sent = await native.text
        .call(input as Response)
        .catch(async () => (input as Request).text());
      return new Response(null, { status: 204 });
    });
    await app.fetch(
      new Request(`${APP}/save`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: '{"a":1}',
      }),
    );
    expect(sent).toBe('{"a":1}');
    const [request] = await app.seen();
    expect(request).toMatchObject({
      method: "PUT",
      requestBody: { kind: "text", text: '{"a":1}' },
    });
  });

  it("leaves out the dev server's own requests", async () => {
    const app = page(async () => json({}));
    await app.fetch("/@vite/client");
    await app.fetch("/_next/static/chunks/a.js");
    await app.fetch("/main.1234.hot-update.json");
    await app.fetch("/", { headers: { "next-hmr-refresh": "1" } });
    await app.fetch("data:text/plain,hi");
    await app.fetch("/api/next");
    expect((await app.seen()).map(({ url }) => url)).toEqual([
      `${APP}/api/next`,
    ]);
  });

  it("doesn't fill up from a page that never stops asking", async () => {
    const app = page(async () => new Response(null, { status: 204 }));
    for (let index = 0; index < 1_000; index++) void app.fetch(`/${index}`);
    expect((await app.seen()).length).toBeLessThanOrEqual(300);
  });
});

/** Just enough of one, answering when told to. */
class FakeXhr extends EventTarget {
  static last: FakeXhr;
  readyState = 0;
  status = 0;
  statusText = "";
  responseType = "";
  response: unknown = "";
  responseText = "";
  sent: unknown;
  open(method: string, url: string) {
    void [method, url];
    FakeXhr.last = this;
    this.readyState = 1;
  }
  setRequestHeader(name: string, value: string) {
    void [name, value];
  }
  send(body?: unknown) {
    this.sent = body;
  }
  getAllResponseHeaders() {
    return "content-type: application/json\r\nx-one: a: b\r\n";
  }
  getResponseHeader() {
    return "application/json";
  }
  answer(status: number, text: string) {
    this.status = status;
    this.readyState = 2;
    this.dispatchEvent(new Event("readystatechange"));
    this.readyState = 4;
    this.response = this.responseText = text;
    this.dispatchEvent(new Event("load"));
    this.dispatchEvent(
      Object.assign(new Event("loadend"), { loaded: text.length }),
    );
  }
}

describe("XMLHttpRequest", () => {
  const xhrPage = () => {
    // A class of its own, as the script changes its prototype.
    const Xhr = class extends FakeXhr {};
    for (const name of ["open", "send", "setRequestHeader"] as const) {
      Object.assign(Xhr.prototype, { [name]: FakeXhr.prototype[name] });
    }
    const app = page(async () => json({}));
    app.load(Xhr);
    return { app, xhr: new Xhr() };
  };

  it("reports the request, its headers and its answer", async () => {
    const { app, xhr } = xhrPage();
    xhr.open("post", "/api/save");
    xhr.setRequestHeader("X-Page", "1");
    xhr.send("a=1");
    xhr.answer(500, '{"error":"no"}');
    const [request] = await app.seen();
    expect(request).toMatchObject({
      via: "xhr",
      method: "POST",
      status: 500,
      state: "done",
      requestBody: { text: "a=1" },
      responseBody: { text: '{"error":"no"}' },
    });
    expect(request.requestHeaders).toContainEqual(["x-page", "1"]);
    expect(request.responseHeaders).toContainEqual(["x-one", "a: b"]);
    expect(app.logged).toEqual(["POST /api/save 500"]);
  });

  it("counts a request dropped by opening it again as stopped", async () => {
    const { app, xhr } = xhrPage();
    xhr.open("GET", "/a");
    xhr.send();
    xhr.open("GET", "/b");
    xhr.send();
    xhr.answer(200, "{}");
    const seen = await app.seen();
    expect(seen.map(({ state }) => state)).toEqual(["aborted", "done"]);
  });
});
