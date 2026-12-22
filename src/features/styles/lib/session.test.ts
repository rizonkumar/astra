import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { StyleRequest } from "./protocol";
import { StyleSession } from "./session";

/** Answers every call with its method's name, or with an error. */
class FakeWorker {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: { message: string }) => void) | null = null;
  terminate = vi.fn();
  failing = false;
  sent: string[] = [];
  postMessage({ id, method }: StyleRequest) {
    this.sent.push(method);
    const data = this.failing
      ? { id, ok: false, error: "no theme" }
      : { id, ok: true, result: method };
    queueMicrotask(() => this.onmessage?.({ data }));
  }
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const start = () => {
  const workers: FakeWorker[] = [];
  const session = new StyleSession(() => {
    const worker = new FakeWorker();
    workers.push(worker);
    return worker as unknown as Worker;
  });
  return { session, workers };
};

it("sends the project again when Tailwind's theme didn't download", async () => {
  const { session, workers } = start();
  workers[0].failing = true;
  await session.setProject(new Map(), "css");
  workers[0].failing = false;
  await vi.runAllTimersAsync();
  expect(workers[0].sent).toEqual(["setProject", "setProject"]);
});

it("starts a new worker after a crash, but not without end", async () => {
  const { session, workers } = start();
  await session.setProject(new Map(), "css");
  workers[0].onerror?.({ message: "crash" });
  await expect(session.call("problems", "a", "")).rejects.toThrow("crash");
  await vi.runAllTimersAsync();
  expect(workers).toHaveLength(2);
  expect(workers[1].sent).toEqual(["setProject"]);
  await expect(session.call("problems", "a", "")).resolves.toBe("problems");
  session.dispose();
  await vi.runAllTimersAsync();
  expect(workers).toHaveLength(2);
});
