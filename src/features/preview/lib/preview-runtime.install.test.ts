import type { WebContainer } from "@webcontainer/api";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Doc, Id } from "../../../../convex/_generated/dataModel";
import { PreviewRuntime } from "./preview-runtime";

const box = vi.hoisted(() => ({ container: null as unknown }));
vi.mock("./webcontainer", () => ({
  getWebContainer: async () => box.container,
  teardownWebContainer: async () => undefined,
}));

interface Spawned {
  command: string;
  exit: (code: number) => void;
  killed: boolean;
}

/** A container whose installs end at once; a dev server runs until killed. */
const fakeContainer = () => {
  const spawned: Spawned[] = [];
  const events: Record<string, (...args: never[]) => void> = {};
  let installExit = 0;
  const container = {
    workdir: "/home/project",
    fs: {
      mkdir: async () => "",
      rm: async () => undefined,
      writeFile: async () => undefined,
      readdir: async () => [],
    },
    mount: async () => undefined,
    setPreviewScript: async () => undefined,
    on: (name: string, listener: () => void) => {
      events[name] = listener;
      return () => undefined;
    },
    spawn: async (name: string, args: string[]) => {
      const command = [name, ...args].join(" ");
      let exit: Spawned["exit"] = () => undefined;
      const exited = new Promise<number>((resolve) => (exit = resolve));
      const process: Spawned = { command, exit, killed: false };
      spawned.push(process);
      if (command !== "npm run dev") exit(installExit);
      return {
        output: new ReadableStream({ start: (stream) => stream.close() }),
        exit: exited,
        kill: () => {
          process.killed = true;
          exit(143);
        },
      };
    },
  };
  box.container = container as unknown as WebContainer;
  return {
    spawned,
    ran: () => spawned.map(({ command }) => command),
    serverReady: (url: string) =>
      (events["server-ready"] as unknown as (p: number, u: string) => void)(
        5173,
        url,
      ),
    failInstalls: (fail: boolean) => {
      installExit = fail ? 1 : 0;
    },
  };
};

let version = 0;
const project = (manifest: object | string) =>
  [
    {
      _id: "p" as Id<"files">,
      name: "package.json",
      type: "file",
      content:
        typeof manifest === "string" ? manifest : JSON.stringify(manifest),
      updatedAt: ++version,
    },
  ] as Doc<"files">[];

const settle = () => vi.advanceTimersByTimeAsync(1_500);

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("window", { location: { origin: "http://flint.test" } });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the preview when package.json changes", () => {
  it("installs what changed and starts the dev server again", async () => {
    const { ran, spawned, serverReady } = fakeContainer();
    const runtime = new PreviewRuntime();
    runtime.start(project({ dependencies: { react: "^18.0.0" } }));
    await settle();
    serverReady("http://app");
    await settle();
    expect(runtime.getSnapshot().status).toBe("running");

    runtime.sync(project({ dependencies: { react: "^19.0.0" } }));
    await vi.advanceTimersByTimeAsync(500);
    expect(ran()).toEqual(["npm install", "npm run dev"]);
    await settle();
    expect(ran()).toEqual([
      "npm install",
      "npm run dev",
      "npm install",
      "npm run dev",
    ]);
    expect(spawned[1].killed).toBe(true);
    // Stopping the old server isn't a failure.
    expect(runtime.getSnapshot()).toMatchObject({
      status: "starting",
      previewUrl: null,
      error: null,
    });
  });

  it("leaves it alone for a script, another order or half a file", async () => {
    const { ran } = fakeContainer();
    const runtime = new PreviewRuntime();
    runtime.start(project({ dependencies: { a: "1", b: "1" } }));
    await settle();
    for (const next of [
      { scripts: { dev: "vite" }, dependencies: { b: "1", a: "1" } },
      '{ "dependencies": { "a": ',
    ]) {
      runtime.sync(project(next));
      await settle();
    }
    expect(ran()).toEqual(["npm install", "npm run dev"]);
  });

  it("recovers from a failed install once package.json is put right", async () => {
    const { ran, failInstalls } = fakeContainer();
    failInstalls(true);
    const runtime = new PreviewRuntime();
    runtime.start(project({ dependencies: { "no-such": "1" } }));
    await settle();
    expect(runtime.getSnapshot().status).toBe("error");
    failInstalls(false);
    runtime.sync(project({ dependencies: {} }));
    await settle();
    expect(ran()).toEqual(["npm install", "npm install", "npm run dev"]);
    expect(runtime.getSnapshot()).toMatchObject({ status: "starting" });
  });

  it("installs without a dev server when none was wanted", async () => {
    const { ran } = fakeContainer();
    const runtime = new PreviewRuntime();
    runtime.prepare(project({}));
    await settle();
    runtime.prepare(project({ devDependencies: { vitest: "4" } }));
    await settle();
    expect(ran()).toEqual(["npm install", "npm install"]);
    expect(runtime.getSnapshot().status).toBe("ready");
  });
});
