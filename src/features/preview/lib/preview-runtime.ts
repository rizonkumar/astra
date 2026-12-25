import {
  PreviewMessageType,
  type Unsubscribe,
  type WebContainer,
  type WebContainerProcess,
} from "@webcontainer/api";

import { redactEnv, type EnvVars } from "@/features/env/lib/env-vars";
import { parseCommand } from "@/lib/shell-command";

import type { Doc, Id } from "../../../../convex/_generated/dataModel";
import {
  COMMAND_TIMEOUT_MS,
  MAX_COMMAND_OUTPUT_CHARS,
  tailOutput,
} from "../../../../convex/lib/commands";
import { cutText } from "../../../../convex/lib/text";
import {
  BranchRunner,
  type BranchRef,
  type BranchServerState,
  type ExecOptions,
} from "./branch-runner";
import type { BranchLayerRow } from "./branch-workspace";
import {
  buildFileTree,
  parentPath,
  snapshotFiles,
  type MountedEntry,
} from "./file-tree";
import { OutputLog } from "./output-log";
import { INSTALL_DELAY_MS, packageNeeds } from "./package-needs";
import { previewScript } from "./preview-script";
import { lastOutput } from "./process-output";
import { toPlainText } from "./terminal-text";
import { getWebContainer, teardownWebContainer } from "./webcontainer";

export const DEFAULT_INSTALL_COMMAND = "npm install";
export const DEFAULT_DEV_COMMAND = "npm run dev";

/** Branches whose output is kept; the one that ran longest ago goes first. */
const MAX_BRANCH_OUTPUTS = 8;
/** How long a branch's dev server outlives the last preview showing it. */
const BRANCH_SERVER_GRACE_MS = 60_000;
/** Raw output kept per agent command, before escape codes are stripped. */
const MAX_COMMAND_RAW_LENGTH = MAX_COMMAND_OUTPUT_CHARS * 4;
/** Terminal output attached to a failure for "Fix with agent". */
const MAX_ISSUE_OUTPUT = 8_000;
/** Exit codes the shell convention uses for "timed out" and "not runnable". */
const EXIT_TIMED_OUT = 124;
const EXIT_NOT_RUNNABLE = 127;
const EXIT_STOPPED = 130;

/** `ready`: booted and installed for agent commands, no dev server yet. */
export type PreviewStatus =
  | "idle"
  | "booting"
  | "installing"
  | "ready"
  | "starting"
  | "running"
  | "error";

/** A failure the user can hand to the agent ("Fix with agent"). */
export interface PreviewIssue {
  /** What failed, e.g. "$ npm install" or "Preview error". */
  title: string;
  /** Plain-text output or stack that shows the error. */
  output: string;
}

export interface PreviewState {
  status: PreviewStatus;
  previewUrl: string | null;
  error: string | null;
  /** True once the install step settled; agent commands can run from then on. */
  canRunCommands: boolean;
  /** The agent command running right now, if any; the latest of several. */
  agentCommand: string | null;
  /** Thread branches that printed something, oldest first. */
  branchOutputs: BranchOutput[];
  /** Dev servers of thread branches, by branch id. */
  branchServers: Record<string, BranchServer>;
  issue: PreviewIssue | null;
}

export interface BranchServer extends BranchServerState {
  issue: PreviewIssue | null;
}

/** A thread branch with output of its own, next to main's. */
export interface BranchOutput {
  id: string;
  /** "flint/…". */
  name: string;
  log: OutputLog;
  /** The command it runs right now, if any. */
  command: string | null;
}

export interface CommandResult {
  exitCode: number;
  /** Plain-text tail of the command's output. */
  output: string;
}

export interface PreviewSettings {
  installCommand?: string;
  devCommand?: string;
}

const NOT_RUNNING: CommandResult = {
  exitCode: EXIT_NOT_RUNNABLE,
  output: "The browser container is not running.",
};

const STOPPED: CommandResult = { exitCode: EXIT_STOPPED, output: "Stopped." };

const INITIAL_STATE: PreviewState = {
  status: "idle",
  previewUrl: null,
  error: null,
  canRunCommands: false,
  agentCommand: null,
  branchOutputs: [],
  branchServers: {},
  issue: null,
};

/** Flint's own variables win, but its Node options join the project's. */
const mergeEnv = (project: EnvVars, own: EnvVars = {}): EnvVars => ({
  ...project,
  ...own,
  ...(project.NODE_OPTIONS &&
    own.NODE_OPTIONS && {
      NODE_OPTIONS: `${own.NODE_OPTIONS} ${project.NODE_OPTIONS}`,
    }),
});

/**
 * What the agent's own commands get. Database addresses are swapped for one
 * that goes nowhere, so a command can't change the database without the
 * approval that `changeDatabase` asks for; a build that only checks that the
 * variable is there still works.
 */
export const withoutDatabases = (env: EnvVars): EnvVars =>
  Object.fromEntries(
    Object.entries(env).map(([name, value]) => [
      name,
      /^\s*["']?postgres(?:ql)?:\/\//i.test(value)
        ? "postgresql://flint:hidden@database.invalid/hidden"
        : value,
    ]),
  );

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/**
 * Drives one WebContainer session: mount → install → dev server, streams
 * process output to attached terminals and keeps the container's files in
 * sync with Convex. Exposes a `useSyncExternalStore`-compatible store.
 */
export class PreviewRuntime {
  private state = INITIAL_STATE;
  private readonly listeners = new Set<() => void>();
  /** What main's install, dev server and commands print. */
  readonly output = new OutputLog();
  /** Incremented on every reset; async work from older runs is discarded. */
  private run = 0;
  private container: WebContainer | null = null;
  private processes: WebContainerProcess[] = [];
  private unsubscribers: Unsubscribe[] = [];
  private mounted = new Map<Id<"files">, MountedEntry>();
  private syncQueue: Promise<void> = Promise.resolve();
  private files: Doc<"files">[] = [];
  /** Paths of `of`, the files they were read from. */
  private paths: { of: Doc<"files">[]; all: Set<string> } | null = null;
  private settings: PreviewSettings = {};
  /** The project's environment variables, for every process it starts. */
  private env: EnvVars = {};
  /** Agent commands run one at a time, in order. */
  private commandQueue: Promise<unknown> = Promise.resolve();
  /** Labels of the agent commands running now: main's and the branches'. */
  private activeCommands: string[] = [];
  /** Commands of thread branches, in folders of their own. */
  private branches: BranchRunner | null = null;
  /** Ports open in the container, whoever opened them. */
  private openPorts = new Set<number>();
  private lastCommand: string | null = null;
  /** How many pieces of `quietly` are going on. */
  private quiet = 0;
  /** Whether a boot goes on to the dev server (the Preview pane is open). */
  private wantsDevServer = false;
  /** Main's dev server, or null while there is none. */
  private server: WebContainerProcess | null = null;
  /** Incremented when it stops; one that was still starting is then dropped. */
  private serverRun = 0;
  /** What main's last install was for, also when it failed. */
  private installedNeeds: string | null = null;
  /** The next install, once package.json has settled. */
  private installTimer: ReturnType<typeof setTimeout> | undefined;
  /** Who shows each branch's preview now, by branch id. */
  private readonly branchHolders = new Map<string, number>();
  /** Dev servers nobody looks at, about to stop. */
  private readonly branchStops = new Map<
    string,
    ReturnType<typeof setTimeout>
  >();

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = () => this.state;

  configure = (settings: PreviewSettings) => {
    this.settings = settings;
  };

  /** Variables for processes started from now on. */
  setEnv = (env: EnvVars) => {
    this.env = env;
  };

  getEnv = () => this.env;

  /** Changed variables: a dev server only reads them when it starts, so it restarts. */
  applyEnv = (env: EnvVars) => {
    this.setEnv(env);
    const branches = Object.keys(this.state.branchServers).length > 0;
    if (this.state.status === "idle" || !(this.wantsDevServer || branches)) {
      return false;
    }
    this.reload();
    return true;
  };

  /** `text` without the values of the project's secret variables. */
  redact = (text: string) => redactEnv(text, this.env);

  /**
   * For the Preview pane: boots on first call (through to the dev server);
   * afterwards syncs the latest files, and starts the dev server if a
   * background boot left it off.
   */
  start = (files: Doc<"files">[]) => {
    this.wantsDevServer = true;
    if (this.state.status === "idle") {
      this.files = files;
      void this.boot(this.run);
      return;
    }
    this.sync(files);
    if (this.state.status === "ready" && this.container) {
      void this.startDevServer(this.run, this.container);
    }
  };

  /**
   * For agent commands: boots without a dev server on first call (mount and
   * install only); afterwards only syncs the latest files.
   */
  prepare = (files: Doc<"files">[]) => {
    if (this.state.status === "idle") {
      this.files = files;
      void this.boot(this.run);
    } else {
      this.sync(files);
    }
  };

  /**
   * Resolves once commands can run, the boot failed, or the runtime was
   * reset. A runtime that has not started booting keeps it pending.
   */
  whenRunnable = () => {
    const run = this.run;
    const settled = () =>
      run !== this.run ||
      this.state.canRunCommands ||
      this.state.status === "error";
    return new Promise<void>((resolve) => {
      if (settled()) return resolve();
      const unsubscribe = this.subscribe(() => {
        if (!settled()) return;
        unsubscribe();
        resolve();
      });
    });
  };

  restart = (settings?: PreviewSettings) => {
    if (settings) this.configure(settings);
    this.reset();
    this.wantsDevServer = true;
    this.output.clearOutput();
    void this.boot(this.run);
  };

  /**
   * Restarts everything that ran. Main's dev server only if it was wanted;
   * branches' are started again by the previews showing them.
   */
  reload = (settings?: PreviewSettings) => {
    const { wantsDevServer } = this;
    this.restart(settings);
    this.wantsDevServer = wantsDevServer;
  };

  dismissIssue = () => this.setState({ issue: null });

  /** Writes a file only the container has, e.g. next to its packages. */
  writeToolFile = async (path: string, content: string) => {
    const { container } = this;
    if (!container) throw new Error(NOT_RUNNING.output);
    const parent = parentPath(path);
    if (parent) await container.fs.mkdir(parent, { recursive: true });
    await container.fs.writeFile(path, content);
  };

  /** Removes a file or folder only the container has, if it is there. */
  removeToolFile = async (path: string) => {
    await this.container?.fs.rm(path, { recursive: true, force: true });
  };

  /**
   * Starts a Node script of Flint's own next to the project's packages. It
   * isn't shown in the output, and stops with the container.
   */
  startTool = async (script: string) => {
    const { container, run } = this;
    if (!container) throw new Error(NOT_RUNNING.output);
    const process = await container.spawn("node", [script], {
      env: { NO_COLOR: "1" },
    });
    if (run !== this.run) {
      this.killQuietly(process);
      throw new Error("The browser container was reset.");
    }
    this.trackProcess(process);
    return process;
  };

  /** Reads the container's files (installed packages), or null before the install. */
  installedFiles = () => {
    const { container } = this;
    if (!container || !this.state.canRunCommands) return null;
    return {
      readdir: (path: string) =>
        container.fs.readdir(path, { withFileTypes: true }),
      readFile: (path: string) => container.fs.readFile(path, "utf-8"),
    };
  };

  /**
   * Runs an agent command after any earlier one, echoing it to the terminal.
   * `onOutput` receives the plain-text tail as it grows. Never rejects.
   */
  runCommand = (command: string, onOutput?: (output: string) => void) =>
    this.enqueue(command, { label: command, onOutput });

  /**
   * Runs a command the user asked for, e.g. their tests, in the same queue.
   * `label` is what the terminal shows; aborting `signal` stops it.
   */
  runUserCommand = (command: string, label: string, signal: AbortSignal) =>
    this.enqueue(command, { label, signal, byUser: true });

  private enqueue(command: string, options: Omit<ExecOptions, "timeoutMs">) {
    // A rejected earlier command must not stop the ones queued after it.
    const result = this.commandQueue
      .catch(() => undefined)
      .then(() => this.executeCommand(command, options));
    this.commandQueue = result;
    return result;
  }

  /**
   * Runs an agent command against a thread branch: main's latest files with
   * the branch's changes over them, in a folder of the branch's own. Main's
   * files, packages and preview stay as they are. Never rejects.
   */
  runBranchCommand = async (
    branch: BranchRef,
    layer: BranchLayerRow[],
    command: string,
    onOutput?: (output: string) => void,
  ): Promise<CommandResult> => {
    if (!this.branches || !this.state.canRunCommands) return NOT_RUNNING;
    try {
      return await this.branches.run(branch, layer, command, onOutput);
    } catch (error) {
      return { exitCode: EXIT_NOT_RUNNABLE, output: errorMessage(error) };
    }
  };

  /**
   * Runs a branch's dev server next to main's, or gives a running one the
   * branch's latest files. Waits for the container, which the caller boots.
   */
  serveBranch = async (branch: BranchRef, layer: BranchLayerRow[]) => {
    await this.whenRunnable();
    try {
      await this.branches?.serve(branch, layer);
    } catch (error) {
      this.branchLog(branch).write(
        `\n[flint] File sync failed: ${errorMessage(error)}\n`,
      );
    }
  };

  restartBranch = async (branch: BranchRef, layer: BranchLayerRow[]) => {
    this.branches?.stopServer(branch.id);
    await this.serveBranch(branch, layer);
  };

  dismissBranchIssue = (id: string) => {
    const server = this.state.branchServers[id];
    if (server) this.setBranchServer(id, { ...server, issue: null });
  };

  /**
   * Keeps a branch's dev server running until the returned release is
   * called, and a little longer: switching away and back shouldn't restart it.
   */
  retainBranch = (id: string) => {
    clearTimeout(this.branchStops.get(id));
    this.branchStops.delete(id);
    this.branchHolders.set(id, (this.branchHolders.get(id) ?? 0) + 1);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const left = (this.branchHolders.get(id) ?? 1) - 1;
      if (left > 0) {
        this.branchHolders.set(id, left);
        return;
      }
      this.branchHolders.delete(id);
      this.branchStops.set(
        id,
        setTimeout(() => {
          this.branchStops.delete(id);
          this.branches?.stopServer(id);
        }, BRANCH_SERVER_GRACE_MS),
      );
    };
  };

  /** Kills processes, tears the container down and returns to `idle`. */
  reset = () => {
    this.run++;
    this.wantsDevServer = false;
    for (const process of this.processes) {
      try {
        process.kill();
      } catch {
        // Already exited.
      }
    }
    this.processes = [];
    this.server = null;
    this.serverRun++;
    this.installedNeeds = null;
    clearTimeout(this.installTimer);
    this.lastCommand = null;
    this.unsubscribers.forEach((unsubscribe) => unsubscribe());
    this.unsubscribers = [];
    this.container = null;
    this.branches = null;
    this.activeCommands = [];
    this.openPorts = new Set();
    this.mounted = new Map();
    this.syncQueue = Promise.resolve();
    void teardownWebContainer();
    this.setState(INITIAL_STATE);
  };

  sync = (files: Doc<"files">[]) => {
    this.files = files;
    const container = this.container;
    if (!container) return;
    this.syncQueue = this.syncQueue
      .then(() => this.applyDiff(container, files))
      .then(() => {
        this.installChanged();
        return this.branches?.refreshAll();
      })
      .then(() => undefined)
      .catch((error) =>
        this.writeOutput(
          `\n[flint] File sync failed: ${errorMessage(error)}\n`,
        ),
      );
  };

  /**
   * Does `work`, which opens main's first page out of sight, without telling
   * the user about errors that page throws: they didn't open it.
   */
  quietly = async <T>(work: () => Promise<T>) => {
    this.quiet += 1;
    try {
      return await work();
    } finally {
      this.quiet -= 1;
    }
  };

  /** Whether main, or the branch while it has a folder, has a file at `path`. */
  hasFile = (path: string, branchId: string | null) => {
    const onBranch = branchId && this.branches?.hasFile(branchId, path);
    if (typeof onBranch === "boolean") return onBranch;
    if (this.paths?.of !== this.files) {
      const all = new Set<string>();
      for (const entry of snapshotFiles(this.files).values()) {
        if (entry.type === "file") all.add(entry.path);
      }
      this.paths = { of: this.files, all };
    }
    return this.paths.all.has(path);
  };

  /** Resolves once the files given so far are in the container. */
  whenSynced = () => this.syncQueue;

  private setState(patch: Partial<PreviewState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((listener) => listener());
  }

  private fail(message: string) {
    this.writeOutput(`\n[flint] ${message}\n`);
    this.setState({
      status: "error",
      error: message,
      previewUrl: null,
      issue: {
        title: this.lastCommand ? `$ ${this.lastCommand}` : "Preview error",
        output: cutText(
          this.redact(toPlainText(this.output.text)),
          -MAX_ISSUE_OUTPUT,
        ),
      },
    });
  }

  private writeOutput(data: string) {
    this.output.write(data);
  }

  /** The branch's output log, made on its first command. */
  private branchLog({ id, name }: BranchRef) {
    const { branchOutputs } = this.state;
    const known = branchOutputs.find((output) => output.id === id);
    if (known) return known.log;
    const log = new OutputLog();
    const idle = branchOutputs.findIndex((output) => !output.command);
    this.setState({
      branchOutputs: [
        ...(branchOutputs.length >= MAX_BRANCH_OUTPUTS && idle !== -1
          ? branchOutputs.toSpliced(idle, 1)
          : branchOutputs),
        { id, name, log, command: null },
      ],
    });
    return log;
  }

  private setBranchServer(id: string, server: BranchServer | null) {
    const branchServers = { ...this.state.branchServers };
    if (server) branchServers[id] = server;
    else delete branchServers[id];
    this.setState({ branchServers });
  }

  private onBranchServer(
    { id, name }: BranchRef,
    server: BranchServerState | null,
  ) {
    if (!server) return this.setBranchServer(id, null);
    const log = this.branchLog({ id, name });
    let issue = this.state.branchServers[id]?.issue ?? null;
    if (server.status === "error") {
      log.write(`\n[flint] ${server.error}\n`);
      issue = {
        title: `Preview of ${name}`,
        output: cutText(this.redact(toPlainText(log.text)), -MAX_ISSUE_OUTPUT),
      };
    } else if (server.status === "installing") issue = null;
    this.setBranchServer(id, { ...server, issue });
  }

  private setBranchCommand(run: number, id: string, command: string | null) {
    if (run !== this.run) return;
    this.setState({
      branchOutputs: this.state.branchOutputs.map((output) =>
        output.id === id ? { ...output, command } : output,
      ),
    });
  }

  private async boot(run: number) {
    const isCurrent = () => run === this.run;
    this.setState({ status: "booting", previewUrl: null, error: null });

    try {
      const container = await getWebContainer();
      if (!isCurrent()) return;

      this.unsubscribers.push(
        container.on("server-ready", (port, url) => {
          void this.showServer(run, port, url);
        }),
        container.on("port", (port, type, url) => {
          if (!isCurrent()) return;
          if (type === "open") {
            this.openPorts.add(port);
          } else {
            this.openPorts.delete(port);
            this.branches?.releasePort(port, url);
          }
          if (type === "close" && url === this.state.previewUrl) {
            this.setState({ status: "starting", previewUrl: null });
          }
        }),
        container.on("error", ({ message }) => {
          if (isCurrent()) this.fail(message);
        }),
        container.on("preview-message", (message) => {
          if (
            !isCurrent() ||
            message.type === PreviewMessageType.ConsoleError
          ) {
            return;
          }
          const issue = {
            title: "Preview error",
            output: this.redact(
              [message.message, message.stack].filter(Boolean).join("\n"),
            ),
          };
          const branch = Object.entries(this.state.branchServers).find(
            ([, server]) => server.previewUrl?.includes(`--${message.port}--`),
          );
          if (branch) this.setBranchServer(branch[0], { ...branch[1], issue });
          else if (!this.quiet || message.pathname !== "/") {
            this.setState({ issue });
          }
        }),
      );

      // Without it the preview still works, just with no console or picker.
      await container
        .setPreviewScript(previewScript(window.location.origin))
        .catch((error) =>
          console.warn("[preview] couldn't add the preview script", error),
        );
      if (!isCurrent()) return;

      const snapshot = snapshotFiles(this.files);
      await container.mount(buildFileTree(snapshot.values()));
      if (!isCurrent()) return;
      this.mounted = snapshot;
      this.container = container;
      this.branches = new BranchRunner({
        container,
        mainFiles: () => snapshotFiles(this.files).values(),
        installCommand: () =>
          this.settings.installCommand || DEFAULT_INSTALL_COMMAND,
        devCommand: () => this.settings.devCommand || DEFAULT_DEV_COMMAND,
        exec: (script, options) => this.exec(run, container, script, options),
        spawnServer: async (script, { label, branch, env }) => {
          const log = this.branchLog(branch);
          log.write(`\n$ ${label}\n`);
          return this.spawnTo(run, container, log, "jsh", ["-c", script], env);
        },
        onServer: (branch, server) => {
          if (isCurrent()) this.onBranchServer(branch, server);
        },
      });
      this.sync(this.files);

      this.setState({ status: "installing" });
      // The agent may run commands even if install failed, e.g. to fix it.
      await this.install(run, container).finally(() => {
        if (!isCurrent()) return;
        this.setState({ canRunCommands: true });
        // package.json may have changed while it ran.
        this.installChanged();
      });
      if (!isCurrent()) return;

      if (this.wantsDevServer) await this.startDevServer(run, container);
      else this.setState({ status: "ready" });
    } catch (error) {
      if (isCurrent()) this.fail(errorMessage(error));
    }
  }

  private needs() {
    for (const { path, content } of this.mounted.values()) {
      if (path === "package.json") return packageNeeds(content);
    }
    return null;
  }

  private install(run: number, container: WebContainer) {
    this.installedNeeds = this.needs();
    return this.runToCompletion(
      run,
      container,
      parseCommand(this.settings.installCommand || DEFAULT_INSTALL_COMMAND),
    );
  }

  /** Whether package.json asks for other packages than the last install did. */
  private needsInstall() {
    const needs = this.needs();
    return needs !== null && needs !== this.installedNeeds;
  }

  /**
   * Installs what changed in package.json, once it has settled: it is saved
   * while it is being typed. The first install is the boot's.
   */
  private installChanged() {
    clearTimeout(this.installTimer);
    if (!this.state.canRunCommands || !this.needsInstall()) return;
    this.installTimer = setTimeout(() => {
      const { run } = this;
      // In the commands' queue, so none runs with half its packages.
      this.commandQueue = this.commandQueue
        .catch(() => undefined)
        .then(() => this.reinstall(run));
    }, INSTALL_DELAY_MS);
  }

  /** Dev servers read packages when they start, so main's starts again after. */
  private async reinstall(run: number) {
    await this.syncQueue;
    const { container } = this;
    if (run !== this.run || !container || !this.needsInstall()) return;
    this.stopDevServer();
    this.setState({
      status: "installing",
      previewUrl: null,
      error: null,
      issue: null,
    });
    try {
      await this.install(run, container);
      if (run !== this.run) return;
      if (this.wantsDevServer) void this.startDevServer(run, container);
      else this.setState({ status: "ready" });
    } catch (error) {
      if (run === this.run) this.fail(errorMessage(error));
    }
  }

  private stopDevServer() {
    const { server } = this;
    this.serverRun++;
    this.server = null;
    if (server) this.killQuietly(server);
  }

  /**
   * Shows a server that just opened in the preview. The first one owns it;
   * later ones (another port, a tool the dev server started) don't replace it
   * until it closes, and a branch command's test server never shows.
   */
  private async showServer(run: number, port: number, url: string) {
    this.openPorts.add(port);
    if (await this.branches?.takePort(port, url)) return;
    if (
      run === this.run &&
      !this.state.previewUrl &&
      this.openPorts.has(port)
    ) {
      this.setState({ status: "running", previewUrl: url });
    }
  }

  private async startDevServer(run: number, container: WebContainer) {
    const serverRun = ++this.serverRun;
    const isCurrent = () => run === this.run && serverRun === this.serverRun;
    try {
      this.setState({ status: "starting" });
      const dev = parseCommand(this.settings.devCommand || DEFAULT_DEV_COMMAND);
      const server = dev.pop();
      if (!server) throw new Error("The dev command is empty");
      await this.runToCompletion(run, container, dev);
      if (!isCurrent()) return;

      const process = await this.spawn(run, container, server);
      if (!isCurrent()) {
        this.killQuietly(process);
        return;
      }
      this.server = process;
      void process.exit.then(
        (code) => {
          if (isCurrent()) this.fail(`Dev server exited with code ${code}`);
        },
        // Tearing the container down rejects it; that isn't a failure.
        () => undefined,
      );
    } catch (error) {
      if (isCurrent()) this.fail(errorMessage(error));
    }
  }

  private async runToCompletion(
    run: number,
    container: WebContainer,
    commands: string[][],
  ) {
    for (const argv of commands) {
      const code = await (await this.spawn(run, container, argv)).exit;
      if (run !== this.run) return;
      if (code !== 0) {
        throw new Error(`\`${argv.join(" ")}\` exited with code ${code}`);
      }
    }
  }

  private async spawn(
    run: number,
    container: WebContainer,
    [command, ...args]: string[],
  ) {
    this.lastCommand = [command, ...args].join(" ");
    this.writeOutput(`\n$ ${this.lastCommand}\n`);
    return this.spawnTo(run, container, this.output, command, args);
  }

  /** Starts a process that prints to `log` for as long as it runs. */
  private async spawnTo(
    run: number,
    container: WebContainer,
    log: OutputLog,
    command: string,
    args: string[],
    env?: Record<string, string>,
  ) {
    const process = await container.spawn(command, args, {
      env: mergeEnv(this.env, env),
    });
    // A reset while spawning was in flight already killed everything it knew
    // about; this process is new, so stop it here.
    if (run !== this.run) {
      this.killQuietly(process);
      return process;
    }
    this.trackProcess(process);
    process.output
      .pipeTo(
        new WritableStream({
          write: (chunk) => {
            if (run === this.run) log.write(chunk);
          },
        }),
      )
      .catch(() => undefined);
    return process;
  }

  private killQuietly(process: WebContainerProcess) {
    try {
      process.kill();
    } catch {
      // Already exited.
    }
  }

  /** Keeps `process` killable on reset, and forgets it once it exits. */
  private trackProcess(process: WebContainerProcess) {
    this.processes.push(process);
    void process.exit
      .catch(() => undefined)
      .then(() => {
        this.processes = this.processes.filter((p) => p !== process);
      });
  }

  private async executeCommand(
    command: string,
    options: Omit<ExecOptions, "timeoutMs">,
  ): Promise<CommandResult> {
    const run = this.run;
    try {
      // Run against the latest files, not a half-applied sync.
      await this.syncQueue;
      const container = this.container;
      if (!container || !this.state.canRunCommands) return NOT_RUNNING;
      if (options.signal?.aborted) return STOPPED;
      return await this.exec(run, container, command, {
        ...options,
        timeoutMs: COMMAND_TIMEOUT_MS,
      });
    } catch (error) {
      return { exitCode: EXIT_NOT_RUNNABLE, output: errorMessage(error) };
    }
  }

  /**
   * Runs `script` in a shell until it exits or times out, live in main's
   * output or its branch's.
   */
  private async exec(
    run: number,
    container: WebContainer,
    script: string,
    {
      label,
      branch,
      env,
      timeoutMs,
      onOutput,
      signal,
      byUser = false,
    }: ExecOptions,
  ): Promise<CommandResult> {
    let raw = "";
    let timedOut = false;
    const plain = () => tailOutput(this.redact(toPlainText(raw)));
    const log = branch ? this.branchLog(branch) : this.output;
    const echo = (data: string) => {
      if (run === this.run) log.write(data);
    };
    const active = branch ? `${label} (${branch.name})` : label;

    // Only the agent's commands show as "Agent is running …".
    if (!byUser) this.setActive(run, [...this.activeCommands, active]);
    if (branch) this.setBranchCommand(run, branch.id, label);
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stop: (() => void) | undefined;
    try {
      echo(`\n${byUser ? "" : "\u001b[2m[agent]\u001b[22m "}$ ${label}\n`);
      const process = await container.spawn("jsh", ["-c", script], {
        env: mergeEnv(byUser ? this.env : withoutDatabases(this.env), env),
      });
      if (run !== this.run) {
        this.killQuietly(process);
        return {
          exitCode: EXIT_NOT_RUNNABLE,
          output: "The browser container was reset.",
        };
      }
      this.trackProcess(process);
      timer = setTimeout(() => {
        timedOut = true;
        process.kill();
      }, timeoutMs);
      stop = () => this.killQuietly(process);
      signal?.addEventListener("abort", stop);
      if (signal?.aborted) stop();

      const read = process.output
        .pipeTo(
          new WritableStream({
            write: (chunk) => {
              if (run !== this.run) return;
              log.write(chunk);
              raw = (raw + chunk).slice(-MAX_COMMAND_RAW_LENGTH);
              onOutput?.(plain());
            },
          }),
        )
        .catch(() => undefined);

      const exitCode = await process.exit;
      clearTimeout(timer);
      // The last lines, often the error, can still be on their way.
      await lastOutput(read);

      if (timedOut) {
        const notice = `Stopped after ${COMMAND_TIMEOUT_MS / 60_000} minutes.`;
        echo(`\n[flint] ${notice}\n`);
        return { exitCode: EXIT_TIMED_OUT, output: `${plain()}\n${notice}` };
      }
      if (signal?.aborted) {
        echo("\n[flint] Stopped.\n");
        return STOPPED;
      }
      return { exitCode, output: plain() };
    } finally {
      clearTimeout(timer);
      if (stop) signal?.removeEventListener("abort", stop);
      if (!byUser) {
        const index = this.activeCommands.indexOf(active);
        this.setActive(run, this.activeCommands.toSpliced(index, 1));
      }
      if (branch) this.setBranchCommand(run, branch.id, null);
    }
  }

  private setActive(run: number, commands: string[]) {
    if (run !== this.run) return;
    this.activeCommands = commands;
    this.setState({ agentCommand: commands.at(-1) ?? null });
  }

  private async applyDiff(container: WebContainer, files: Doc<"files">[]) {
    if (container !== this.container) return;
    const next = snapshotFiles(files);
    // Recorded as it goes, so a failure half way leaves `mounted` matching
    // what is really in the container.
    const mounted = new Map(this.mounted);

    try {
      for (const [id, entry] of this.mounted) {
        if (next.get(id)?.path !== entry.path) {
          await container.fs.rm(entry.path, { recursive: true, force: true });
          mounted.delete(id);
        }
      }

      for (const [id, entry] of next) {
        const previous = mounted.get(id);
        if (
          previous?.path === entry.path &&
          previous.updatedAt === entry.updatedAt
        ) {
          continue;
        }
        if (entry.type === "folder") {
          await container.fs.mkdir(entry.path, { recursive: true });
        } else if (entry.content !== undefined) {
          const parent = parentPath(entry.path);
          if (parent) await container.fs.mkdir(parent, { recursive: true });
          await container.fs.writeFile(entry.path, entry.content);
        }
        mounted.set(id, entry);
      }
    } finally {
      if (container === this.container) this.mounted = mounted;
    }
  }
}
