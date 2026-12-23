import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it, vi } from "vitest";

import {
  arePushKeys,
  isPushEndpoint,
} from "../../../../convex/lib/pushEndpoint";
import { clickedThread } from "./clicked-thread";

describe("isPushEndpoint", () => {
  it("takes the browsers' push services", () => {
    for (const url of [
      "https://fcm.googleapis.com/fcm/send/abc",
      "https://updates.push.services.mozilla.com/wpush/v2/abc",
      "https://web.push.apple.com/abc",
      "https://wns2-am3p.notify.windows.com/w/?token=abc",
    ]) {
      expect(isPushEndpoint(url), url).toBe(true);
    }
  });

  it("refuses everything else", () => {
    for (const url of [
      "http://fcm.googleapis.com/x",
      "https://fcm.googleapis.com:8443/x",
      "https://user@fcm.googleapis.com/x",
      "https://localhost/x",
      "https://10.0.0.1/x",
      "https://fcm.googleapis.com.evil.test/x",
      "https://evilnotify.windows.com/x",
      "not a url",
      `https://fcm.googleapis.com/${"a".repeat(1000)}`,
    ]) {
      expect(isPushEndpoint(url), url).toBe(false);
    }
  });

  it("checks the size of the keys", () => {
    expect(arePushKeys("B".repeat(87), "a".repeat(22))).toBe(true);
    expect(arePushKeys("B".repeat(20), "a".repeat(22))).toBe(false);
    expect(arePushKeys("B".repeat(87), "a b".repeat(8))).toBe(false);
  });
});

const CHROME = "Mozilla/5.0 Chrome/140.0 Safari/537.36";

/** Runs `public/sw.js` against a fake worker scope. */
const load = (
  windows: { url: string; visibilityState: string; focused?: boolean }[],
  userAgent = CHROME,
) => {
  const handlers: Record<string, (event: unknown) => void> = {};
  const clients = windows.map((w) => ({
    ...w,
    focus: vi.fn(),
    postMessage: vi.fn(),
  }));
  const close = vi.fn();
  const scope = {
    navigator: { userAgent },
    addEventListener: (type: string, handler: (event: unknown) => void) => {
      handlers[type] = handler;
    },
    clients: { matchAll: async () => clients, openWindow: vi.fn() },
    registration: {
      showNotification: vi.fn(),
      getNotifications: async () => [{ close }],
    },
  };
  const source = readFileSync(join(process.cwd(), "public/sw.js"), "utf8");
  new Function("self", source)(scope);
  const dispatch = async (type: string, event: object) => {
    let done: unknown;
    handlers[type]({ ...event, waitUntil: (p: unknown) => (done = p) });
    await done;
  };
  const message = { title: "T", body: "Finished", tag: "flint-1" };
  const thread = { _id: "t1", projectId: "p1" };
  const push = () =>
    dispatch("push", { data: { json: () => ({ ...message, thread }) } });
  const click = () =>
    dispatch("notificationclick", {
      notification: { close: vi.fn(), data: { thread } },
    });
  return { scope, clients, close, handlers, push, click, thread };
};

describe("service worker", () => {
  it("handles no fetches, so it can't serve anything stale", () => {
    expect(load([]).handlers.fetch).toBeUndefined();
  });

  it("shows a push unless a Flint window is visible", async () => {
    const hidden = load([
      { url: "https://f.test/agent", visibilityState: "hidden" },
      // The home page wouldn't tell the user anything.
      { url: "https://f.test/", visibilityState: "visible" },
    ]);
    await hidden.push();
    expect(hidden.scope.registration.showNotification).toHaveBeenCalledOnce();

    const visible = load([
      { url: "https://f.test/projects/p1", visibilityState: "visible" },
    ]);
    await visible.push();
    expect(visible.scope.registration.showNotification).not.toHaveBeenCalled();
  });

  it("shows and clears it at once where a push must show something", async () => {
    const safari = load(
      [{ url: "https://f.test/agent", visibilityState: "visible" }],
      "Mozilla/5.0 Version/19.0 Safari/605.1.15",
    );
    await safari.push();
    expect(safari.scope.registration.showNotification).toHaveBeenCalledOnce();
    expect(safari.close).toHaveBeenCalledOnce();
  });

  it("opens the thread in an open window, or a new one", async () => {
    const open = load([
      { url: "https://f.test/agent", visibilityState: "hidden" },
    ]);
    await open.click();
    expect(open.clients[0].focus).toHaveBeenCalled();
    const [sent] = open.clients[0].postMessage.mock.calls[0];
    expect(clickedThread(sent)).toEqual(open.thread);

    const closed = load([]);
    await closed.click();
    expect(closed.scope.clients.openWindow).toHaveBeenCalledWith(
      "/agent/p1?thread=t1",
    );
  });

  it("ignores other messages", () => {
    expect(clickedThread(null)).toBeNull();
    expect(clickedThread({ type: "other" })).toBeNull();
    expect(clickedThread({ type: "flint:open-thread", thread: {} })).toBeNull();
  });
});
