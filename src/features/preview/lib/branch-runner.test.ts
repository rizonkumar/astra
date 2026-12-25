import type { WebContainer, WebContainerProcess } from "@webcontainer/api";
import { describe, expect, it, vi } from "vitest";

import {
  BranchRunner,
  type BranchHost,
  type BranchServerState,
  type ExecOptions,
} from "./branch-runner";
import {
  COMMAND_PORTS_DIR,
  type BranchLayerRow,
  type WorkspaceSync,
} from "./branch-workspace";
import type { MountedEntry } from "./file-tree";
import type { CommandResult } from "./preview-runtime";

const OK: CommandResult = { exitCode: 0, output: "ok" };

interface FakeServer {
  script: string;
  port: string;
  /** Folder it marks its ports in. */
  ports: string;
  killed: boolean;
  exit: (code: number) => void;
}

/** A container that keeps written files in memory and records what it ran. */
const setup = ({
  main = { "a.ts": "main" },
  exec = async () => OK,
}: {
  main?: Record<string, string>;
  exec?: (command: string, options: ExecOptions) => Promise<CommandResult>;
} = {}) => {
  const written = new Map<string, string>();
  const syncs: WorkspaceSync[] = [];
  const removed: string[] = [];
  const commands: { dir: string; command: string }[] = [];
  /** Ports marked in each folder. */
  const ports: Record<string, string[]> = {};
  const servers: FakeServer[] = [];
  const reported: Record<string, BranchServerState | null> = {};
  let syncExit = 0;
  const container = {
    workdir: "/home/project",
    fs: {
      mkdir: async () => "",
      writeFile: async (path: string, content: string) => {
        written.set(path, content);
      },
      rm: async () => undefined,
      readdir: async (path: string) => ports[path] ?? [],
    },
    spawn: async (name: string, args: string[]) => {
      if (name === "rm") removed.push(args[1]);
      else syncs.push(JSON.parse(written.get(args[2])!) as WorkspaceSync);
      return {
        output: new ReadableStream({ start: (c) => c.close() }),
        exit: Promise.resolve(name === "rm" ? 0 : syncExit),
      };
    },
  } as unknown as WebContainer;
  const host: BranchHost = {
    container,
    mainFiles: () =>
      Object.entries(main).map(([path, content]): MountedEntry => ({
        path,
        type: "file",
        updatedAt: 1,
        content,
      })),
    installCommand: () => "npm install",
    devCommand: () => "npm run dev",
    spawnServer: async (script, { env }) => {
      let exit: (code: number) => void = () => undefined;
      const server: FakeServer = {
        script,
        port: env.PORT,
        ports: env.FLINT_BRANCH_PORTS.replace("/home/project/", ""),
        killed: false,
        exit: (code) => exit(code),
      };
      servers.push(server);
      return {
        exit: new Promise<number>((resolve) => (exit = resolve)),
        kill: () => {
          server.killed = true;
          exit(143);
        },
      } as WebContainerProcess;
    },
    onServer: ({ id }, state) => {
      reported[id] = state;
    },
    exec: async (script, options) => {
      const [guard, ...rest] = script.split("\n");
      const command = rest.join("\n");
      const dir = /^cd (\S+) \|\| exit 1$/.exec(guard)?.[1];
      if (!dir) throw new Error(`Not guarded: ${script}`);
      commands.push({ dir, command });
      return exec(command, options);
    },
  };
  return {
    runner: new BranchRunner(host),
    main,
    syncs,
    removed,
    commands,
    ports,
    servers,
    reported,
    failSync: (exit: number) => {
      syncExit = exit;
    },
  };
};

const branch = (id: string) => ({ id, name: `flint/${id}` });
const edit: BranchLayerRow[] = [
  { path: "a.ts", kind: "file", content: "branch" },
];
const withPackages = (...names: string[]) =>
  JSON.stringify({
    dependencies: Object.fromEntries(names.map((name) => [name, "^1.0.0"])),
  });
const ran = (commands: { command: string }[]) =>
  commands.map(({ command }) => command);

describe("BranchRunner", () => {
  it("runs in a folder outside main's with the branch's files", async () => {
    const { runner, syncs, commands } = setup();
    expect(await runner.run(branch("one"), edit, "node a.ts")).toEqual(OK);
    expect(commands).toHaveLength(1);
    expect(commands[0].dir).toMatch(/^\/home\/flint-branches\/one/);
    expect(syncs).toEqual([
      { remove: [], folders: [], files: { "a.ts": "branch" } },
    ]);
  });

  it("installs once per branch and only syncs what changed since", async () => {
    const { runner, main, syncs, commands } = setup({
      main: { "package.json": "{}", "a.ts": "main" },
    });
    await runner.run(branch("one"), edit, "npm test");
    main["b.ts"] = "added on main";
    await runner.run(branch("one"), edit, "npm run build");
    expect(ran(commands)).toEqual(["npm install", "npm test", "npm run build"]);
    expect(syncs[1]).toEqual({
      remove: [],
      folders: [],
      files: { "b.ts": "added on main" },
    });
  });

  it("installs again when package.json asks for other packages", async () => {
    const { runner, main, commands } = setup({
      main: { "package.json": withPackages("zod") },
    });
    await runner.run(branch("one"), [], "npm test");
    main["package.json"] = JSON.stringify({
      scripts: { test: "vitest" },
      ...JSON.parse(withPackages("zod")),
    });
    await runner.run(branch("one"), [], "npm test");
    main["package.json"] = withPackages("zod", "date-fns");
    await runner.run(branch("one"), [], "npm test");
    expect(ran(commands)).toEqual([
      "npm install",
      "npm test",
      "npm test",
      "npm install",
      "npm test",
    ]);
  });

  it("doesn't install before an install", async () => {
    const { runner, commands } = setup({ main: { "package.json": "{}" } });
    await runner.run(branch("one"), [], "npm install zod");
    await runner.run(branch("one"), [], "npm test");
    expect(ran(commands)).toEqual(["npm install zod", "npm test"]);
  });

  it("reports a failed install with the command, and tries again next time", async () => {
    const { runner, commands } = setup({
      main: { "package.json": "{}" },
      exec: async (command) =>
        command === "npm install" ? { exitCode: 1, output: "E404" } : OK,
    });
    const result = await runner.run(branch("one"), [], "npm test");
    expect(result.exitCode).toBe(0);
    expect(result.output).toContain("E404");
    expect(result.output).toContain("exit code 1");
    expect(result.output.endsWith("$ npm test\nok")).toBe(true);
    await runner.run(branch("one"), [], "npm test");
    expect(ran(commands).filter((c) => c === "npm install")).toHaveLength(2);
  });

  it("runs one branch's commands in order and different branches together", async () => {
    const finish = new Map<string, () => void>();
    const { runner, commands } = setup({
      exec: (command) =>
        new Promise((resolve) =>
          finish.set(command, () => resolve({ exitCode: 0, output: command })),
        ),
    });
    const first = runner.run(branch("one"), [], "first");
    const second = runner.run(branch("one"), [], "second");
    const other = runner.run(branch("two"), [], "other");
    await expect.poll(() => finish.size).toBe(2);
    expect(ran(commands).sort()).toEqual(["first", "other"]);
    finish.get("first")!();
    await first;
    await expect.poll(() => finish.has("second")).toBe(true);
    finish.get("second")!();
    finish.get("other")!();
    await Promise.all([second, other]);
  });

  it("keeps three branches, dropping the least recently used idle one", async () => {
    const { runner, removed, commands } = setup();
    for (const id of ["one", "two", "three", "four"]) {
      await runner.run(branch(id), [], "ls");
    }
    expect(removed).toEqual([commands[0].dir]);
    // A dropped branch starts over in a new folder.
    await runner.run(branch("one"), [], "ls");
    expect(commands.at(-1)!.dir).not.toBe(commands[0].dir);
    expect(removed).toHaveLength(2);
  });

  it("waits for a free place when every branch is busy", async () => {
    const finish: (() => void)[] = [];
    const { runner, commands } = setup({
      exec: () => new Promise((resolve) => finish.push(() => resolve(OK))),
    });
    const runs = ["one", "two", "three", "four"].map((id) =>
      runner.run(branch(id), [], id),
    );
    await expect.poll(() => finish.length).toBe(3);
    expect(ran(commands)).not.toContain("four");
    finish[0]();
    await expect.poll(() => finish.length).toBe(4);
    finish.forEach((done) => done());
    await Promise.all(runs);
  });

  it("waits without spinning while three servers start", async () => {
    let finish: () => void = () => undefined;
    const installing = new Promise<void>((resolve) => (finish = resolve));
    const { runner, commands } = setup({
      main: { "package.json": "{}" },
      exec: async (command) => {
        if (command === "npm install") await installing;
        return OK;
      },
    });
    const starting = ["a", "b", "c"].map((id) => runner.serve(branch(id), []));
    const fourth = runner.run(branch("d"), [], "npm test");
    // Reached only when the wait gives other work a turn.
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(ran(commands)).not.toContain("npm test");
    finish();
    await Promise.all(starting);
    await fourth;
    expect(ran(commands)).toContain("npm test");
  });

  it("fails without running when the files can't be written, then recovers", async () => {
    const { runner, commands, failSync } = setup();
    failSync(1);
    await expect(runner.run(branch("one"), edit, "ls")).rejects.toThrow(
      "Couldn't write",
    );
    expect(commands).toEqual([]);
    failSync(0);
    expect(await runner.run(branch("one"), edit, "ls")).toEqual(OK);
  });

  it("knows the ports its commands opened", async () => {
    const { runner, ports } = setup();
    ports[COMMAND_PORTS_DIR] = ["4000"];
    expect(await runner.takePort(4000, "http://4000")).toBe(false);
    await runner.run(branch("one"), [], "npm test");
    expect(await runner.takePort(4000, "http://4000")).toBe(true);
    expect(await runner.takePort(5173, "http://5173")).toBe(false);
  });
});

describe("BranchRunner dev servers", () => {
  const PACKAGE = { "package.json": "{}", "a.ts": "main" };

  it("installs, starts in the branch's folder and shows its first port", async () => {
    const { runner, commands, servers, ports, reported } = setup({
      main: PACKAGE,
    });
    await runner.serve(branch("one"), edit);
    expect(ran(commands)).toEqual(["npm install"]);
    expect(servers[0].script).toBe(
      `cd ${commands[0].dir} || exit 1\nnpm run dev`,
    );
    expect(reported.one).toMatchObject({ status: "starting" });

    ports[servers[0].ports] = ["4301", "9229"];
    expect(await runner.takePort(4301, "http://app")).toBe(true);
    expect(await runner.takePort(9229, "http://tool")).toBe(true);
    expect(await runner.takePort(3000, "http://main")).toBe(false);
    expect(reported.one).toEqual({
      status: "running",
      previewUrl: "http://app",
      error: null,
    });
    runner.releasePort(4301, "http://app");
    expect(reported.one).toMatchObject({
      status: "starting",
      previewUrl: null,
    });
  });

  it("gives a running server the latest files instead of starting another", async () => {
    const { runner, main, syncs, servers } = setup();
    await runner.serve(branch("one"), edit);
    await runner.serve(branch("one"), [{ ...edit[0], content: "newer" }]);
    main["b.ts"] = "added on main";
    await runner.refreshAll();
    expect(servers).toHaveLength(1);
    expect(syncs.map(({ files }) => files)).toEqual([
      { "a.ts": "branch" },
      { "a.ts": "newer" },
      { "b.ts": "added on main" },
    ]);
  });

  it("installs changed packages and starts the server again, once they settle", async () => {
    vi.useFakeTimers();
    const { runner, main, commands, servers, reported } = setup({
      main: { "package.json": withPackages("zod") },
    });
    await runner.serve(branch("one"), []);
    main["package.json"] = withPackages("zod", "date");
    await runner.refreshAll();
    await vi.advanceTimersByTimeAsync(500);
    main["package.json"] = withPackages("zod", "date-fns");
    await runner.refreshAll();
    expect(servers).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(ran(commands)).toEqual(["npm install", "npm install"]);
    expect(servers.map(({ killed }) => killed)).toEqual([true, false]);
    expect(reported.one).toMatchObject({ status: "starting" });
    vi.useRealTimers();
  });

  it("runs two branches' servers on different ports", async () => {
    const { runner, servers } = setup();
    await Promise.all([
      runner.serve(branch("one"), []),
      runner.serve(branch("two"), []),
    ]);
    expect(servers[0].port).not.toBe(servers[1].port);
    expect(servers[0].ports).not.toBe(servers[1].ports);
  });

  it("reports a failed install, and doesn't retry on its own", async () => {
    const { runner, commands, servers, reported } = setup({
      main: PACKAGE,
      exec: async () => ({ exitCode: 1, output: "E404" }),
    });
    await runner.serve(branch("one"), []);
    await runner.serve(branch("one"), edit);
    expect(reported.one).toMatchObject({
      status: "error",
      error: "`npm install` exited with code 1",
    });
    expect(ran(commands)).toHaveLength(1);
    expect(servers).toEqual([]);
  });

  it("reports a server that exits, but not one it stopped", async () => {
    const { runner, servers, reported } = setup();
    await runner.serve(branch("one"), []);
    servers[0].exit(1);
    await expect.poll(() => reported.one?.status).toBe("error");

    await runner.serve(branch("two"), []);
    runner.stopServer("two");
    expect(servers[1].killed).toBe(true);
    await Promise.resolve();
    expect(reported.two).toBeNull();
  });

  it("drops a branch without a server before one with", async () => {
    const { runner, servers, reported } = setup();
    await runner.serve(branch("one"), []);
    for (const id of ["two", "three", "four"]) {
      await runner.run(branch(id), [], "ls");
    }
    expect(servers[0].killed).toBe(false);
    expect(reported.one).toMatchObject({ status: "starting" });
  });
});
