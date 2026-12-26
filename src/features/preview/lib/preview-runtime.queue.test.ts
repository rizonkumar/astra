import { describe, expect, it, vi } from "vitest";

import { PreviewRuntime } from "./preview-runtime";

describe("PreviewRuntime.runCommand", () => {
  it("answers 'not running' without a container, and keeps the queue moving", async () => {
    const runtime = new PreviewRuntime();
    const first = await runtime.runCommand("ls");
    const second = await runtime.runCommand("pwd");
    expect(first.exitCode).toBe(127);
    expect(second.exitCode).toBe(127);
    expect(runtime.getSnapshot().agentCommand).toBeNull();
  });

  /** A runtime whose next command exits first and writes `late` after that. */
  const exitingBeforeOutput = (
    late: (write: (text: string) => void) => void,
  ) => {
    const runtime = new PreviewRuntime();
    const output = new ReadableStream<string>({
      start: (stream) => {
        stream.enqueue("1 failed\n");
        late((text) => {
          stream.enqueue(text);
          stream.close();
        });
      },
    });
    const container = {
      spawn: async () => ({ output, exit: Promise.resolve(1), kill() {} }),
    };
    Object.assign(runtime, { container });
    Object.assign(runtime.getSnapshot(), { canRunCommands: true });
    return runtime;
  };

  it("gives output that arrives just after the command exits", async () => {
    const runtime = exitingBeforeOutput((write) =>
      setTimeout(() => write("Expected 1, got 2"), 20),
    );
    expect(await runtime.runCommand("npm test")).toEqual({
      exitCode: 1,
      output: "1 failed\nExpected 1, got 2",
    });
  });

  it("doesn't wait for a program left running with the output open", async () => {
    vi.useFakeTimers();
    const runtime = exitingBeforeOutput(() => undefined);
    const result = runtime.runCommand("npm start &");
    await vi.advanceTimersByTimeAsync(5_000);
    await expect(result).resolves.toMatchObject({ exitCode: 1 });
    vi.useRealTimers();
  });
});
