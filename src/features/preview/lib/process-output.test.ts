import { afterEach, describe, expect, it, vi } from "vitest";

import { readUntilExit } from "./process-output";

afterEach(() => vi.useRealTimers());

/** A process that has ended, whose output is still to come. */
const ended = () => {
  let stream!: ReadableStreamDefaultController<string>;
  const output = new ReadableStream<string>({
    start: (controller) => void (stream = controller),
  });
  return { stream, process: { output, exit: Promise.resolve(3) } };
};

describe("readUntilExit", () => {
  it("gives the exit code after the last output", async () => {
    const { stream, process } = ended();
    const terminal: string[] = [];
    const done = readUntilExit(process, (data) => terminal.push(data)).then(
      (code) => terminal.push(`exit ${code}`),
    );
    setTimeout(() => {
      stream.enqueue("bye");
      stream.close();
    }, 20);
    await done;
    expect(terminal).toEqual(["bye", "exit 3"]);
  });

  it("doesn't wait for a program left running with the output open", async () => {
    vi.useFakeTimers();
    const code = readUntilExit(ended().process, () => undefined);
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(code).resolves.toBe(3);
  });
});
