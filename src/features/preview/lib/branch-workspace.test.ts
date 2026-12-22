import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  APPLY_SYNC_SCRIPT,
  emptyWorkspace,
  isInstallCommand,
  layBranchOverMain,
  planSync,
  PORT_HOOK_SCRIPT,
  type BranchLayerRow,
  type WorkspaceFiles,
} from "./branch-workspace";
import type { MountedEntry } from "./file-tree";

const file = (path: string, content?: string): MountedEntry => ({
  path,
  type: "file",
  updatedAt: 1,
  content,
});
const folder = (path: string): MountedEntry => ({
  path,
  type: "folder",
  updatedAt: 1,
});
const row = (
  path: string,
  kind: BranchLayerRow["kind"],
  content?: string,
): BranchLayerRow => ({ path, kind, content });

const workspace = (
  files: Record<string, string>,
  folders: string[] = [],
): WorkspaceFiles => ({
  files: new Map(Object.entries(files)),
  folders: new Set(folders),
});

describe("layBranchOverMain", () => {
  it("lays edits, new paths and deletions over main and skips binaries", () => {
    const result = layBranchOverMain(
      [
        folder("src"),
        file("src/a.ts", "main a"),
        file("src/b.ts", "main b"),
        file("src/c.ts", "main c"),
        file("logo.png"),
      ],
      [
        row("src/a.ts", "file", "branch a"),
        row("src/b.ts", "deleted"),
        row("docs", "folder"),
        row("docs/new.md", "file", "new"),
      ],
    );
    expect(result).toEqual(
      workspace(
        { "src/a.ts": "branch a", "src/c.ts": "main c", "docs/new.md": "new" },
        ["src", "docs"],
      ),
    );
  });
});

describe("planSync", () => {
  it("is null when nothing changed", () => {
    const files = workspace({ "a.ts": "1" }, ["src"]);
    expect(planSync(files, files)).toBeNull();
  });

  it("writes only what differs and removes what is gone", () => {
    expect(
      planSync(
        workspace({ "a.ts": "1", "b.ts": "1", "old/c.ts": "1" }, ["old"]),
        workspace({ "a.ts": "1", "b.ts": "2", "new/d.ts": "1" }, ["new"]),
      ),
    ).toEqual({
      remove: ["old/c.ts", "old"],
      folders: ["new"],
      files: { "b.ts": "2", "new/d.ts": "1" },
    });
  });

  it("keeps a deleted folder that still holds a file", () => {
    expect(
      planSync(
        workspace({ "src/a.ts": "1", "src/b.ts": "1" }, ["src"]),
        workspace({ "src/b.ts": "1" }),
      )?.remove,
    ).toEqual(["src/a.ts"]);
  });
});

describe("isInstallCommand", () => {
  it.each(["npm install", "npm i zod", "npm ci", "pnpm add zod", "yarn"])(
    "%s installs",
    (command) => expect(isInstallCommand(command)).toBe(true),
  );
  it.each(["npm test", "npm run install-hooks", "yarn build", "npx tsc"])(
    "%s doesn't",
    (command) => expect(isInstallCommand(command)).toBe(false),
  );
});

describe("scripts run in the container", () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "flint-branch-"));
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it("applies a sync, also when a path changes between file and folder", () => {
    const root = path.join(dir, "branch");
    const apply = (before: WorkspaceFiles, after: WorkspaceFiles) => {
      const source = path.join(dir, "sync.json");
      fs.writeFileSync(source, JSON.stringify(planSync(before, after)));
      const { status } = spawnSync(process.execPath, [
        "-e",
        APPLY_SYNC_SCRIPT,
        source,
        root,
      ]);
      expect(status).toBe(0);
    };
    const first = workspace({ "a.ts": "1", "x/y.ts": "1" }, ["x", "empty"]);
    const second = workspace({ "a.ts/b.ts": "2", x: "2" }, ["a.ts"]);
    apply(emptyWorkspace(), first);
    expect(fs.readFileSync(path.join(root, "x/y.ts"), "utf8")).toBe("1");
    expect(fs.existsSync(path.join(root, "empty"))).toBe(true);
    apply(first, second);
    expect(fs.readFileSync(path.join(root, "a.ts/b.ts"), "utf8")).toBe("2");
    expect(fs.readFileSync(path.join(root, "x"), "utf8")).toBe("2");
    expect(fs.existsSync(path.join(root, "empty"))).toBe(false);
  });

  it("marks the port a process opens", () => {
    const hook = path.join(dir, "hook.cjs");
    const ports = path.join(dir, "ports");
    fs.mkdirSync(ports);
    fs.writeFileSync(hook, PORT_HOOK_SCRIPT);
    const { stdout, status } = spawnSync(
      process.execPath,
      [
        "-e",
        `const s = require("http").createServer().listen(0, () => {
          console.log(s.address().port);
          s.close();
        });`,
      ],
      {
        env: {
          ...process.env,
          NODE_OPTIONS: `--require ${hook}`,
          FLINT_BRANCH_PORTS: ports,
        },
        encoding: "utf8",
      },
    );
    expect(status).toBe(0);
    expect(fs.readdirSync(ports)).toEqual([stdout.trim()]);
  });
});
