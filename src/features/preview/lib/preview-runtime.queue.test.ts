import { describe, expect, it } from "vitest";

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
});
