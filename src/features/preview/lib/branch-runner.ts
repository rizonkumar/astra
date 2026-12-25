import type { WebContainer, WebContainerProcess } from "@webcontainer/api";

import { COMMAND_TIMEOUT_MS } from "../../../../convex/lib/commands";
import {
  APPLY_SYNC_SCRIPT,
  COMMAND_PORTS_DIR,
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
import { INSTALL_DELAY_MS, packageNeeds } from "./package-needs";
import type { CommandResult, PreviewStatus } from "./preview-runtime";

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
  /** Aborting it kills the command. */
  signal?: AbortSignal;
  /** The user ran it, not the agent. */
  byUser?: boolean;
}

/** A branch's own dev server, as the preview shows it. */
export interface BranchServerState {
  status: Extract<
    PreviewStatus,
    "installing" | "starting" | "running" | "error"
  >;
  previewUrl: string | null;
  error: string | null;
}

/** Branch dev servers get `PORT`s from here up, clear of main's usual ones. */
const FIRST_SERVER_PORT = 4300;

/** What the runner needs from the preview's runtime. */
export interface BranchHost {
  container: WebContainer;
  mainFiles: () => Iterable<MountedEntry>;
  installCommand: () => string;
  devCommand: () => string;
  /** Runs a shell script and collects its output, echoed to the terminal. */
  exec: (script: string, options: ExecOptions) => Promise<CommandResult>;
  /** Starts a shell script that keeps running, printing to the branch's output. */
  spawnServer: (
    script: string,
    options: { label: string; branch: BranchRef; env: Record<string, string> },
  ) => Promise<WebContainerProcess>;
  /** A branch's dev server changed state; null once it was stopped. */
  onServer: (branch: BranchRef, state: BranchServerState | null) => void;
}

interface DevServer {
  branch: BranchRef;
  /** The branch's changes as last seen, laid over main again when main changes. */
  layer: BranchLayerRow[];
  /** Folder its processes mark their ports in. */
  ports: string;
  process: WebContainerProcess | null;
  state: BranchServerState;
  /** The packages it was started with; other ones need a new start. */
  needs: string | null;
  /** The new start, once package.json has settled. */
  restart?: ReturnType<typeof setTimeout>;
}

interface Workspace {
  dir: string;
  onDisk: WorkspaceFiles;
  /** Its last install worked. */
  installed: boolean;
  /** What that install was for. */
  installedNeeds: string | null;
  /** Commands of one branch run in order; settles when the last one ends. */
  queue: Promise<unknown>;
  running: number;
  lastUsed: number;
  /** One sync at a time: a command's and the live one may meet. */
  syncing: Promise<unknown>;
  server: DevServer | null;
}

const needsOf = ({ onDisk }: Workspace) =>
  packageNeeds(onDisk.files.get("package.json"));

/**
 * Runs commands and dev servers for thread branches in the page's one
 * container. Each branch gets a folder next to main's, with the branch's files
 * and its own installed packages, so nothing it does reaches the files main's preview
 * serves. Branches run in parallel, a branch's own commands in order.
 */
export class BranchRunner {
  private readonly workspaces = new Map<string, Workspace>();
  private readonly root: string;
  private hook: Promise<void> | null = null;
  private opened = 0;
  /** Branches waiting for another one's workspace to be idle. */
  private waiting: (() => void)[] = [];

  constructor(private readonly host: BranchHost) {
    const { workdir } = host.container;
    this.root = `${workdir.slice(0, workdir.lastIndexOf("/"))}/flint-branches`;
  }

  /**
   * Takes a port that just opened if a branch's process opened it: a dev
   * server's shows as that branch's preview, a command's never shows. False
   * when it is main's.
   */
  takePort = async (port: number, url: string) => {
    if (this.workspaces.size === 0) return false;
    for (const { server } of this.workspaces.values()) {
      if (!server || !(await this.isMarked(server.ports, port))) continue;
      // The first one is the app; later ones are tools it started.
      if (!server.state.previewUrl) {
        this.report(server, { status: "running", previewUrl: url });
      }
      return true;
    }
    return this.isMarked(COMMAND_PORTS_DIR, port);
  };

  /** Forgets a closed port, so main can use it next. */
  releasePort = (port: number, url: string) => {
    if (this.workspaces.size === 0) return;
    const folders = [COMMAND_PORTS_DIR];
    for (const { server } of this.workspaces.values()) {
      if (!server) continue;
      folders.push(server.ports);
      if (server.state.previewUrl === url) {
        this.report(server, { status: "starting", previewUrl: null });
      }
    }
    for (const folder of folders) {
      void this.host.container.fs
        .rm(`${folder}/${port}`, { force: true })
        .catch(() => undefined);
    }
  };

  /**
   * Runs the branch's dev server, or gives the one it has the branch's latest
   * files (a failed one waits for a restart). Resolves once it started; its
   * state goes to `onServer`.
   */
  serve = async (branch: BranchRef, layer: BranchLayerRow[]) => {
    const current = this.workspaces.get(branch.id)?.server;
    if (current) {
      current.layer = layer;
      await this.refresh(branch.id);
      return;
    }
    const workspace = await this.open(branch.id);
    // Another call got here while this one waited for room.
    if (workspace.server) {
      this.release(workspace);
      workspace.server.layer = layer;
      return;
    }
    const id = ++this.opened;
    const server: DevServer = {
      branch,
      layer,
      ports: `${PORTS_DIR}/server-${id}`,
      process: null,
      state: { status: "installing", previewUrl: null, error: null },
      needs: null,
    };
    workspace.server = server;
    this.report(server, {});
    try {
      await this.enqueue(workspace, async () => {
        await this.syncTo(workspace, branch.id, server.layer);
        await this.installHook();
        await this.host.container.fs.mkdir(server.ports, { recursive: true });
        if (workspace.server !== server) return;
        server.needs = needsOf(workspace);
        const failed = await this.installPackages(workspace, branch);
        if (failed) {
          throw new Error(
            `\`${failed.command}\` exited with code ${failed.exitCode}`,
          );
        }
      });
      if (workspace.server !== server) return;
      this.report(server, { status: "starting" });
      const command = this.host.devCommand();
      const process = await this.host.spawnServer(
        `cd ${workspace.dir} || exit 1\n${command}`,
        {
          label: command,
          branch,
          env: {
            ...this.hookEnv(server.ports),
            PORT: String(FIRST_SERVER_PORT + (id % 500)),
          },
        },
      );
      // Stopped while it was starting.
      if (workspace.server !== server) {
        process.kill();
        return;
      }
      server.process = process;
      void process.exit.then(
        (code) => {
          if (workspace.server !== server) return;
          this.report(server, {
            status: "error",
            previewUrl: null,
            error: `Dev server exited with code ${code}`,
          });
        },
        // Tearing the container down rejects it; that isn't a failure.
        () => undefined,
      );
    } catch (error) {
      if (workspace.server !== server) return;
      this.report(server, {
        status: "error",
        error: error instanceof Error ? error.message : String(error),
      });
    } finally {
      this.release(workspace);
    }
  };

  /** Lays the branch over main's latest files where its dev server reads them. */
  refresh = async (id: string) => {
    const workspace = this.workspaces.get(id);
    if (!workspace?.server) return;
    await this.syncTo(workspace, id, workspace.server.layer);
    this.restartForPackages(workspace, id);
  };

  /** Dev servers read packages when they start, so changed ones need a new start. */
  private restartForPackages(workspace: Workspace, id: string) {
    const { server } = workspace;
    if (!server) return;
    const changed = () => {
      const needs = needsOf(workspace);
      return needs !== null && server.needs !== null && needs !== server.needs;
    };
    clearTimeout(server.restart);
    if (!changed()) return;
    server.restart = setTimeout(() => {
      if (workspace.server !== server || !changed()) return;
      this.stopServer(id);
      void this.serve(server.branch, server.layer).catch(() => undefined);
    }, INSTALL_DELAY_MS);
  }

  /** Main's files changed: every running branch server sees the new ones. */
  refreshAll = () =>
    Promise.all(
      [...this.workspaces]
        .filter(([, workspace]) => workspace.server)
        .map(([id]) => this.refresh(id)),
    );

  /** Whether the branch's folder has the file; null when it has no folder. */
  hasFile = (id: string, path: string) =>
    this.workspaces.get(id)?.onDisk.files.has(path) ?? null;

  stopServer = (id: string) => {
    const workspace = this.workspaces.get(id);
    const server = workspace?.server;
    if (!server) return;
    workspace.server = null;
    clearTimeout(server.restart);
    server.process?.kill();
    this.host.onServer(server.branch, null);
  };

  run = async (
    branch: BranchRef,
    layer: BranchLayerRow[],
    command: string,
    onOutput?: (output: string) => void,
  ): Promise<CommandResult> => {
    const workspace = await this.open(branch.id);
    return this.enqueue(workspace, () =>
      this.execute(workspace, branch, layer, command, onOutput),
    ).finally(() => {
      this.release(workspace);
    });
  };

  private enqueue<T>(workspace: Workspace, task: () => Promise<T>) {
    const result = workspace.queue.catch(() => undefined).then(task);
    workspace.queue = result.catch(() => undefined);
    return result;
  }

  private report(server: DevServer, patch: Partial<BranchServerState>) {
    server.state = { ...server.state, ...patch };
    this.host.onServer(server.branch, server.state);
  }

  private async isMarked(folder: string, port: number) {
    const marks = await this.host.container.fs
      .readdir(folder)
      .catch((): string[] => []);
    return marks.includes(String(port));
  }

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
        // One that serves a preview goes last.
        .sort(
          ([, a], [, b]) =>
            Number(a.server !== null) - Number(b.server !== null) ||
            a.lastUsed - b.lastUsed,
        )[0];
      if (idle) {
        this.stopServer(idle[0]);
        this.workspaces.delete(idle[0]);
        await this.removeFolder(idle[1].dir);
      } else {
        await new Promise<void>((resolve) => this.waiting.push(resolve));
      }
    }
    const workspace: Workspace = {
      // Never reused, so a folder still being removed can't clash.
      dir: `${this.root}/${id}-${++this.opened}`,
      onDisk: emptyWorkspace(),
      installed: false,
      installedNeeds: null,
      queue: Promise.resolve(),
      running: 1,
      lastUsed: Date.now(),
      syncing: Promise.resolve(),
      server: null,
    };
    this.workspaces.set(id, workspace);
    return workspace;
  }

  /** Ends what `open` counted as running. */
  private release(workspace: Workspace) {
    workspace.running--;
    workspace.lastUsed = Date.now();
    for (const resolve of this.waiting.splice(0)) resolve();
  }

  private async execute(
    workspace: Workspace,
    branch: BranchRef,
    layer: BranchLayerRow[],
    command: string,
    onOutput?: (output: string) => void,
  ): Promise<CommandResult> {
    const deadline = Date.now() + COMMAND_TIMEOUT_MS;
    if (workspace.server) workspace.server.layer = layer;
    await this.syncTo(workspace, branch.id, layer);
    await this.installHook();
    const exec = (script: string, prefix = "") =>
      this.host.exec(`cd ${workspace.dir} || exit 1\n${script}`, {
        label: script,
        branch,
        env: this.hookEnv(COMMAND_PORTS_DIR),
        timeoutMs: Math.max(1_000, deadline - Date.now()),
        onOutput: onOutput && ((output) => onOutput(prefix + output)),
      });

    // The command may be the fix for an install that fails, so it runs anyway.
    let failedInstall = "";
    const installs = isInstallCommand(command);
    if (!installs) {
      const failed = await this.installPackages(workspace, branch, {
        timeoutMs: COMMAND_TIMEOUT_MS,
        onOutput,
      });
      if (failed) {
        failedInstall = `$ ${failed.command}\n${failed.output}\n[flint] Installing packages failed with exit code ${failed.exitCode}.\n\n$ ${command}\n`;
      }
    }

    const result = await exec(command, failedInstall);
    if (installs && result.exitCode === 0) {
      workspace.installed = true;
      workspace.installedNeeds = needsOf(workspace);
    }
    return { ...result, output: failedInstall + result.output };
  }

  /** Installs the branch's packages when they changed; what failed, or null. */
  private async installPackages(
    workspace: Workspace,
    branch: BranchRef,
    {
      timeoutMs = COMMAND_TIMEOUT_MS,
      onOutput,
    }: Partial<Pick<ExecOptions, "timeoutMs" | "onOutput">> = {},
  ) {
    const needs = needsOf(workspace);
    const isCurrent =
      workspace.installed &&
      (needs === null || needs === workspace.installedNeeds);
    if (isCurrent || !workspace.onDisk.files.has("package.json")) return null;
    const command = this.host.installCommand();
    const result = await this.host.exec(
      `cd ${workspace.dir} || exit 1\n${command}`,
      {
        label: command,
        branch,
        env: this.hookEnv(COMMAND_PORTS_DIR),
        timeoutMs,
        onOutput,
      },
    );
    workspace.installed = result.exitCode === 0;
    workspace.installedNeeds = needs;
    return workspace.installed ? null : { command, ...result };
  }

  /** Makes a branch's Node processes mark the ports they open in `folder`. */
  private hookEnv(folder: string) {
    const { workdir } = this.host.container;
    return {
      NODE_OPTIONS: `--require ${workdir}/${PORT_HOOK_PATH}`,
      FLINT_BRANCH_PORTS: `${workdir}/${folder}`,
    };
  }

  private syncTo(workspace: Workspace, id: string, layer: BranchLayerRow[]) {
    const result = workspace.syncing
      .catch(() => undefined)
      .then(() => this.sync(workspace, id, layer));
    workspace.syncing = result.catch(() => undefined);
    return result;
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
      await fs.mkdir(COMMAND_PORTS_DIR, { recursive: true });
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
