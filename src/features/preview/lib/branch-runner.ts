import type { WebContainer } from "@webcontainer/api";

import { COMMAND_TIMEOUT_MS } from "../../../../convex/lib/commands";
import {
  APPLY_SYNC_SCRIPT,
  emptyWorkspace,
  FLINT_DIR,
  isInstallCommand,
  layBranchOverMain,
  planSync,
  PORT_HOOK_PATH,
  PORT_HOOK_SCRIPT,
  PORTS_DIR,
  type BranchLayerRow,
  type WorkspaceFiles,
} from "./branch-workspace";
import type { MountedEntry } from "./file-tree";
import type { CommandResult } from "./preview-runtime";

/**
 * Branches with a folder in the container at once. Each holds its own
 * `node_modules` in the tab's memory, so the least recently used goes first.
 */
const MAX_WORKSPACES = 3;

export interface BranchRef {
  id: string;
  /** "flint/…", for the terminal. */
  name: string;
}

export interface ExecOptions {
  /** The command as the terminal and status line show it. */
  label: string;
  /** The branch it runs for, whose own output it prints to; absent: main. */
  branch?: BranchRef;
  env?: Record<string, string>;
  timeoutMs: number;
  onOutput?: (output: string) => void;
}

/** What the runner needs from the preview's runtime. */
export interface BranchHost {
  container: WebContainer;
  mainFiles: () => Iterable<MountedEntry>;
  installCommand: () => string;
  /** Runs a shell script and collects its output, echoed to the terminal. */
  exec: (script: string, options: ExecOptions) => Promise<CommandResult>;
}

interface Workspace {
  dir: string;
  onDisk: WorkspaceFiles;
  installed: boolean;
  /** Commands of one branch run in order; settles when the last one ends. */
  queue: Promise<unknown>;
  running: number;
  lastUsed: number;
}

/**
 * Runs commands for thread branches in the page's one container. Each branch
 * gets a folder next to main's, with the branch's files and its own
 * installed packages, so nothing it does reaches the files main's preview
 * serves. Branches run in parallel, a branch's own commands in order.
 */
export class BranchRunner {
  private readonly workspaces = new Map<string, Workspace>();
  private readonly root: string;
  private hook: Promise<void> | null = null;
  private opened = 0;

  constructor(private readonly host: BranchHost) {
    const { workdir } = host.container;
    this.root = `${workdir.slice(0, workdir.lastIndexOf("/"))}/flint-branches`;
  }

  /** Whether a process of a branch command opened `port`. */
  ownsPort = async (port: number) => {
    if (this.workspaces.size === 0) return false;
    const marks = await this.host.container.fs
      .readdir(PORTS_DIR)
      .catch((): string[] => []);
    return marks.includes(String(port));
  };

  /** Forgets a closed port, so main can use it next. */
  releasePort = (port: number) => {
    if (this.workspaces.size === 0) return;
    void this.host.container.fs
      .rm(`${PORTS_DIR}/${port}`, { force: true })
      .catch(() => undefined);
  };

  run = async (
    branch: BranchRef,
    layer: BranchLayerRow[],
    command: string,
    onOutput?: (output: string) => void,
  ): Promise<CommandResult> => {
    const workspace = await this.open(branch.id);
    const result = workspace.queue
      .catch(() => undefined)
      .then(() => this.execute(workspace, branch, layer, command, onOutput))
      .finally(() => {
        workspace.running--;
        workspace.lastUsed = Date.now();
      });
    workspace.queue = result.catch(() => undefined);
    return result;
  };

  /**
   * The branch's workspace, making room for a new one when needed. Counted as
   * running from here on, so nobody else drops it before its command starts.
   */
  private async open(id: string) {
    for (;;) {
      const existing = this.workspaces.get(id);
      if (existing) {
        existing.running++;
        return existing;
      }
      if (this.workspaces.size < MAX_WORKSPACES) break;
      const idle = [...this.workspaces]
        .filter(([, workspace]) => workspace.running === 0)
        .sort(([, a], [, b]) => a.lastUsed - b.lastUsed)[0];
      if (idle) {
        this.workspaces.delete(idle[0]);
        await this.removeFolder(idle[1].dir);
      } else {
        await Promise.race(
          [...this.workspaces.values()].map((workspace) => workspace.queue),
        );
      }
    }
    const workspace: Workspace = {
      // Never reused, so a folder still being removed can't clash.
      dir: `${this.root}/${id}-${++this.opened}`,
      onDisk: emptyWorkspace(),
      installed: false,
      queue: Promise.resolve(),
      running: 1,
      lastUsed: Date.now(),
    };
    this.workspaces.set(id, workspace);
    return workspace;
  }

  private async execute(
    workspace: Workspace,
    branch: BranchRef,
    layer: BranchLayerRow[],
    command: string,
    onOutput?: (output: string) => void,
  ): Promise<CommandResult> {
    const deadline = Date.now() + COMMAND_TIMEOUT_MS;
    await this.sync(workspace, branch.id, layer);
    await this.installHook();
    const { workdir } = this.host.container;
    const exec = (script: string, prefix = "") =>
      this.host.exec(`cd ${workspace.dir} || exit 1\n${script}`, {
        label: script,
        branch,
        env: {
          NODE_OPTIONS: `--require ${workdir}/${PORT_HOOK_PATH}`,
          FLINT_BRANCH_PORTS: `${workdir}/${PORTS_DIR}`,
        },
        timeoutMs: Math.max(1_000, deadline - Date.now()),
        onOutput: onOutput && ((output) => onOutput(prefix + output)),
      });

    // The command may be the fix for an install that fails, so it runs anyway.
    let failedInstall = "";
    const installs = isInstallCommand(command);
    if (
      !installs &&
      !workspace.installed &&
      workspace.onDisk.files.has("package.json")
    ) {
      const install = this.host.installCommand();
      const { exitCode, output } = await exec(install);
      workspace.installed = exitCode === 0;
      if (exitCode !== 0) {
        failedInstall = `$ ${install}\n${output}\n[flint] Installing packages failed with exit code ${exitCode}.\n\n$ ${command}\n`;
      }
    }

    const result = await exec(command, failedInstall);
    if (installs && result.exitCode === 0) workspace.installed = true;
    return { ...result, output: failedInstall + result.output };
  }

  /** Brings the branch's folder up to date with its files. */
  private async sync(
    workspace: Workspace,
    id: string,
    layer: BranchLayerRow[],
  ) {
    const next = layBranchOverMain(this.host.mainFiles(), layer);
    const plan = planSync(workspace.onDisk, next);
    if (!plan) return;
    const { fs } = this.host.container;
    const source = `${FLINT_DIR}/sync-${id}.json`;
    await fs.mkdir(FLINT_DIR, { recursive: true });
    await fs.writeFile(source, JSON.stringify(plan));
    const code = await this.runNode(APPLY_SYNC_SCRIPT, source, workspace.dir);
    await fs.rm(source, { force: true }).catch(() => undefined);
    if (code !== 0) {
      // Unknown state on disk: the next command writes everything again.
      workspace.onDisk = emptyWorkspace();
      throw new Error("Couldn't write the branch's files to the container.");
    }
    workspace.onDisk = next;
  }

  private installHook() {
    const write = async () => {
      const { fs } = this.host.container;
      await fs.mkdir(PORTS_DIR, { recursive: true });
      await fs.writeFile(PORT_HOOK_PATH, PORT_HOOK_SCRIPT);
    };
    this.hook ??= write().catch((error) => {
      this.hook = null;
      throw error;
    });
    return this.hook;
  }

  private async runNode(script: string, ...args: string[]) {
    const process = await this.host.container.spawn("node", [
      "-e",
      script,
      ...args,
    ]);
    // An unread stream would hold the process open once its buffer fills.
    void process.output.pipeTo(new WritableStream()).catch(() => undefined);
    return process.exit;
  }

  private async removeFolder(dir: string) {
    const process = await this.host.container.spawn("rm", ["-rf", dir]);
    await process.exit;
  }
}
