import type { WebContainer } from "@webcontainer/api";
import { describe, expect, it } from "vitest";

import {
  BranchRunner,
  type BranchHost,
  type ExecOptions,
} from "./branch-runner";
import type { BranchLayerRow, WorkspaceSync } from "./branch-workspace";
import type { MountedEntry } from "./file-tree";
import type { CommandResult } from "./preview-runtime";

const OK: CommandResult = { exitCode: 0, output: "ok" };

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
  const ports: string[] = [];
  let syncExit = 0;
  const container = {
    workdir: "/home/project",
    fs: {
      mkdir: async () => "",
      writeFile: async (path: string, content: string) => {
        written.set(path, content);
      },
      rm: async () => undefined,
      readdir: async () => ports,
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
    failSync: (exit: number) => {
      syncExit = exit;
    },
  };
};

const branch = (id: string) => ({ id, name: `flint/${id}` });
const edit: BranchLayerRow[] = [
  { path: "a.ts", kind: "file", content: "branch" },
];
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
    ports.push("4000");
    expect(await runner.ownsPort(4000)).toBe(false);
    await runner.run(branch("one"), [], "npm test");
    expect(await runner.ownsPort(4000)).toBe(true);
    expect(await runner.ownsPort(5173)).toBe(false);
  });
});
