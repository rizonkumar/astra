import { describe, expect, it, vi } from "vitest";

import type { LockFile } from "./lock-files";
import { updateLock } from "./update-lock";

const lock: LockFile = {
  kind: "npm",
  path: "package-lock.json",
  text: '{\r\n"lockfileVersion": 3 }',
};

const container = (result: { exitCode: number; output: string }, made = "") => {
  const written = new Map<string, string>();
  const runUserCommand = vi.fn(async () => {
    if (made) written.set("node_modules/.flint/lock/package-lock.json", made);
    return result;
  });
  return {
    written,
    runUserCommand,
    writeToolFile: async (path: string, text: string) =>
      void written.set(path, text),
    removeToolFile: async () => written.clear(),
    installedFiles: () => ({
      readdir: async () => [],
      readFile: async (path: string) => written.get(path) ?? "",
    }),
  };
};

describe("updateLock", () => {
  it("lets npm write it beside the preview's files, and cleans up", async () => {
    const runtime = container(
      { exitCode: 0, output: "" },
      '{\n"lockfileVersion": 3, "a": 1 }',
    );
    const seen: string[][] = [];
    runtime.runUserCommand.mockImplementationOnce(async () => {
      seen.push([...runtime.written.keys()]);
      runtime.written.set(
        "node_modules/.flint/lock/package-lock.json",
        '{\n"lockfileVersion": 3, "a": 1 }',
      );
      return { exitCode: 0, output: "" };
    });
    const files = new Map([[".npmrc", "registry=x"]]);
    // Its line endings stay as they were.
    expect(await updateLock(runtime, lock, "{}", files)).toBe(
      '{\r\n"lockfileVersion": 3, "a": 1 }',
    );
    expect(seen[0]).toEqual([
      "node_modules/.flint/lock/package.json",
      "node_modules/.flint/lock/package-lock.json",
      "node_modules/.flint/lock/.npmrc",
    ]);
    expect(runtime.written.size).toBe(0);
  });

  it("says why npm couldn't", async () => {
    const runtime = container({
      exitCode: 1,
      output:
        "npm error code ETARGET\nnpm error notarget No matching version found for zod@^99.0.0.\nnpm error A complete log of this run can be found in: /x",
    });
    await expect(updateLock(runtime, lock, "{}", new Map())).rejects.toThrow(
      "code ETARGET notarget No matching version found for zod@^99.0.0.",
    );
  });

  it("refuses another format than the project's", async () => {
    const runtime = container(
      { exitCode: 0, output: "" },
      '{"lockfileVersion": 2}',
    );
    await expect(updateLock(runtime, lock, "{}", new Map())).rejects.toThrow(
      "another format",
    );
  });
});
