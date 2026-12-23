import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getNetlifyLog, NETLIFY_LOG_URL } from "./netlify-log";

class FakeSocket extends EventTarget {
  sent: string[] = [];
  closed = false;
  send(data: string) {
    this.sent.push(data);
  }
  close() {
    this.closed = true;
  }
  line(message: object | string) {
    const data =
      typeof message === "string" ? message : JSON.stringify(message);
    this.dispatchEvent(new MessageEvent("message", { data }));
  }
}

const read = () => {
  const socket = new FakeSocket();
  const open = vi.fn(() => socket as unknown as WebSocket);
  const log = getNetlifyLog(
    { token: "tok", siteId: "s1", deployId: "d1" },
    { open },
  );
  return { socket, open, log };
};

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("getNetlifyLog", () => {
  it("asks for the deploy's log and reads it to the build's report", async () => {
    const { socket, open, log } = read();
    socket.dispatchEvent(new Event("open"));
    expect(open).toHaveBeenCalledWith(NETLIFY_LOG_URL);
    expect(JSON.parse(socket.sent[0])).toEqual({
      deploy_id: "d1",
      site_id: "s1",
      access_token: "tok",
    });
    socket.line({ message: "one", section: "building" });
    socket.line("not json");
    socket.line({ log: "two" });
    socket.line({ type: "report", section: "building" });
    await vi.advanceTimersByTimeAsync(500);
    expect(await log).toBe("one\ntwo");
    expect(socket.closed).toBe(true);
  });

  it("ends when no more lines come", async () => {
    const { socket, log } = read();
    socket.dispatchEvent(new Event("open"));
    socket.line({ message: "only" });
    await vi.advanceTimersByTimeAsync(2_500);
    expect(await log).toBe("only");
  });

  it("is empty for a deploy without lines, and fails when unreachable", async () => {
    const quiet = read();
    quiet.socket.dispatchEvent(new Event("open"));
    await vi.advanceTimersByTimeAsync(12_000);
    expect(await quiet.log).toBe("");

    const down = read();
    down.socket.dispatchEvent(new Event("error"));
    await expect(down.log).rejects.toThrow("Couldn't reach");

    const silent = read();
    const failed = expect(silent.log).rejects.toThrow("didn't answer");
    await vi.advanceTimersByTimeAsync(12_000);
    await failed;
  });
});
