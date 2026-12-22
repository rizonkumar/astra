import {
  PreviewMessageType,
  type Unsubscribe,
  type WebContainer,
  type WebContainerProcess,
} from "@webcontainer/api";

import type { Doc, Id } from "../../../../convex/_generated/dataModel";
import {
  COMMAND_TIMEOUT_MS,
  MAX_COMMAND_OUTPUT_CHARS,
  tailOutput,
} from "../../../../convex/lib/commands";
import {
  buildFileTree,
  parentPath,
  snapshotFiles,
  type MountedEntry,
} from "./file-tree";
import { previewScript } from "./preview-script";
import { toPlainText } from "./terminal-text";
import { getWebContainer, teardownWebContainer } from "./webcontainer";

export const DEFAULT_INSTALL_COMMAND = "npm install";
export const DEFAULT_DEV_COMMAND = "npm run dev";

/** Keep the replay buffer bounded; long dev sessions can print a lot. */
const MAX_OUTPUT_LENGTH = 200_000;
/** Raw output kept per agent command, before escape codes are stripped. */
const MAX_COMMAND_RAW_LENGTH = MAX_COMMAND_OUTPUT_CHARS * 4;
/** Terminal output attached to a failure for "Fix with agent". */
const MAX_ISSUE_OUTPUT = 8_000;
/** Exit codes the shell convention uses for "timed out" and "not runnable". */
const EXIT_TIMED_OUT = 124;
const EXIT_NOT_RUNNABLE = 127;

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
  /** The agent command running right now, if any. */
  agentCommand: string | null;
  issue: PreviewIssue | null;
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

export interface TerminalSink {
  write: (data: string) => void;
  clear: () => void;
}

export interface TerminalSource {
  attachTerminal: (sink: TerminalSink) => () => void;
  clearOutput: () => void;
}

const INITIAL_STATE: PreviewState = {
  status: "idle",
  previewUrl: null,
  error: null,
  canRunCommands: false,
  agentCommand: null,
  issue: null,
};

/** Unquoted characters that need a real shell (pipes, redirects, `$VAR`, …). */
const SHELL_META = new Set(["|", ";", "<", ">", "(", ")", "$", "`", "&"]);
/** Characters a backslash escapes inside double quotes. */
const DOUBLE_QUOTE_ESCAPABLE = new Set(['"', "\\", "$", "`"]);
/** Characters a shell still expands inside double quotes. */
const DOUBLE_QUOTE_EXPANDS = new Set(["$", "`"]);
const ENV_ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;

/** Splits on `&&` outside quotes and tokenizes each part like a shell. */
const tokenize = (command: string) => {
  const segments: { argv: string[]; text: string; needsShell: boolean }[] = [];
  let argv: string[] = [];
  let token = "";
  let inToken = false;
  let quote: '"' | "'" | null = null;
  let needsShell = false;
  let start = 0;

  const endToken = () => {
    if (inToken) argv.push(token);
    token = "";
    inToken = false;
  };
  const endSegment = (end: number) => {
    endToken();
    if (argv.length > 0) {
      segments.push({
        argv,
        text: command.slice(start, end).trim(),
        needsShell: needsShell || ENV_ASSIGNMENT.test(argv[0]),
      });
    }
    argv = [];
    needsShell = false;
  };

  for (let index = 0; index < command.length; index++) {
    const char = command[index];
    if (quote) {
      if (char === quote) quote = null;
      else if (
        char === "\\" &&
        quote === '"' &&
        DOUBLE_QUOTE_ESCAPABLE.has(command[index + 1])
      ) {
        token += command[++index];
      } else {
        if (quote === '"' && DOUBLE_QUOTE_EXPANDS.has(char)) needsShell = true;
        token += char;
      }
      continue;
    }
    if (char === "&" && command[index + 1] === "&") {
      endSegment(index);
      index++;
      start = index + 1;
    } else if (char === '"' || char === "'") {
      quote = char;
      inToken = true;
    } else if (char === "\\" && index + 1 < command.length) {
      token += command[++index];
      inToken = true;
    } else if (/\s/.test(char)) {
      endToken();
    } else {
      if (SHELL_META.has(char)) needsShell = true;
      token += char;
      inToken = true;
    }
  }
  // An unclosed quote is a shell syntax error; let the shell report it.
  if (quote) needsShell = true;
  endSegment(command.length);
  return segments;
};

/**
 * Splits `a && b "c d"` into argv lists: `[["a"], ["b", "c d"]]`. `&&` inside
 * quotes stays part of its argument, and quotes honour backslash escapes. A
 * part that needs a shell (a pipe, `;`, `||`, a redirect, `$VAR` or a leading
 * `VAR=value`) becomes `["jsh", "-c", part]` so the shell interprets it.
 */
export const parseCommand = (command: string) =>
  tokenize(command).map(({ argv, text, needsShell }) =>
    needsShell ? ["jsh", "-c", text] : argv,
  );

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/**
 * Drives one WebContainer session: mount → install → dev server, streams
 * process output to attached terminals and keeps the container's files in
 * sync with Convex. Exposes a `useSyncExternalStore`-compatible store.
 */
export class PreviewRuntime implements TerminalSource {
  private state = INITIAL_STATE;
  private readonly listeners = new Set<() => void>();
  private readonly sinks = new Set<TerminalSink>();
  private output = "";
  /** Incremented on every reset; async work from older runs is discarded. */
  private run = 0;
  private container: WebContainer | null = null;
  private processes: WebContainerProcess[] = [];
  private unsubscribers: Unsubscribe[] = [];
  private mounted = new Map<Id<"files">, MountedEntry>();
  private syncQueue: Promise<void> = Promise.resolve();
  private files: Doc<"files">[] = [];
  private settings: PreviewSettings = {};
  /** Agent commands run one at a time, in order. */
  private commandQueue: Promise<unknown> = Promise.resolve();
  private lastCommand: string | null = null;
  /** Whether a boot goes on to the dev server (the Preview pane is open). */
  private wantsDevServer = false;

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

  attachTerminal = (sink: TerminalSink) => {
    if (this.output) sink.write(this.output);
    this.sinks.add(sink);
    return () => {
      this.sinks.delete(sink);
    };
  };

  clearOutput = () => {
    this.output = "";
    this.sinks.forEach((sink) => sink.clear());
  };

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
    this.clearOutput();
    void this.boot(this.run);
  };

  dismissIssue = () => this.setState({ issue: null });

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
  runCommand = (command: string, onOutput?: (output: string) => void) => {
    // A rejected earlier command must not stop the ones queued after it.
    const result = this.commandQueue
      .catch(() => undefined)
      .then(() => this.executeCommand(command, onOutput));
    this.commandQueue = result;
    return result;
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
    this.lastCommand = null;
    this.unsubscribers.forEach((unsubscribe) => unsubscribe());
    this.unsubscribers = [];
    this.container = null;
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
      .catch((error) =>
        this.writeOutput(
          `\n[flint] File sync failed: ${errorMessage(error)}\n`,
        ),
      );
  };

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
        output: toPlainText(this.output).slice(-MAX_ISSUE_OUTPUT),
      },
    });
  }

  private writeOutput(data: string) {
    this.output = (this.output + data).slice(-MAX_OUTPUT_LENGTH);
    this.sinks.forEach((sink) => sink.write(data));
  }

  private async boot(run: number) {
    const isCurrent = () => run === this.run;
    this.setState({ status: "booting", previewUrl: null, error: null });

    try {
      const container = await getWebContainer();
      if (!isCurrent()) return;

      this.unsubscribers.push(
        container.on("server-ready", (_port, url) => {
          // The first server owns the preview; later ones (another port, a
          // tool the dev server started) don't replace it until it closes.
          if (isCurrent() && !this.state.previewUrl) {
            this.setState({ status: "running", previewUrl: url });
          }
        }),
        container.on("port", (_port, type, url) => {
          if (
            isCurrent() &&
            type === "close" &&
            url === this.state.previewUrl
          ) {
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
          this.setState({
            issue: {
              title: "Preview error",
              output: [message.message, message.stack]
                .filter(Boolean)
                .join("\n"),
            },
          });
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
      this.sync(this.files);

      this.setState({ status: "installing" });
      const install = this.settings.installCommand || DEFAULT_INSTALL_COMMAND;
      // The agent may run commands even if install failed, e.g. to fix it.
      await this.runToCompletion(run, container, parseCommand(install)).finally(
        () => {
          if (isCurrent()) this.setState({ canRunCommands: true });
        },
      );
      if (!isCurrent()) return;

      if (this.wantsDevServer) await this.startDevServer(run, container);
      else this.setState({ status: "ready" });
    } catch (error) {
      if (isCurrent()) this.fail(errorMessage(error));
    }
  }

  private async startDevServer(run: number, container: WebContainer) {
    const isCurrent = () => run === this.run;
    try {
      this.setState({ status: "starting" });
      const dev = parseCommand(this.settings.devCommand || DEFAULT_DEV_COMMAND);
      const server = dev.pop();
      if (!server) throw new Error("The dev command is empty");
      await this.runToCompletion(run, container, dev);
      if (!isCurrent()) return;

      const process = await this.spawn(run, container, server);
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
    const process = await container.spawn(command, args);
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
            if (run === this.run) this.writeOutput(chunk);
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
    onOutput?: (output: string) => void,
  ): Promise<CommandResult> {
    const run = this.run;
    let raw = "";
    let timedOut = false;
    let started = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const plain = () => tailOutput(toPlainText(raw));

    try {
      // Run against the latest files, not a half-applied sync.
      await this.syncQueue;
      const container = this.container;
      if (!container || !this.state.canRunCommands) {
        return {
          exitCode: EXIT_NOT_RUNNABLE,
          output: "The browser container is not running.",
        };
      }

      started = true;
      this.setState({ agentCommand: command });
      this.writeOutput(`\n\u001b[2m[agent]\u001b[22m $ ${command}\n`);
      const process = await container.spawn("jsh", ["-c", command]);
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
      }, COMMAND_TIMEOUT_MS);

      process.output
        .pipeTo(
          new WritableStream({
            write: (chunk) => {
              if (run !== this.run) return;
              this.writeOutput(chunk);
              raw = (raw + chunk).slice(-MAX_COMMAND_RAW_LENGTH);
              onOutput?.(plain());
            },
          }),
        )
        .catch(() => undefined);

      const exitCode = await process.exit;

      if (timedOut) {
        const notice = `Stopped after ${COMMAND_TIMEOUT_MS / 60_000} minutes.`;
        this.writeOutput(`\n[flint] ${notice}\n`);
        return { exitCode: EXIT_TIMED_OUT, output: `${plain()}\n${notice}` };
      }
      return { exitCode, output: plain() };
    } catch (error) {
      return { exitCode: EXIT_NOT_RUNNABLE, output: errorMessage(error) };
    } finally {
      clearTimeout(timer);
      if (started && run === this.run) this.setState({ agentCommand: null });
    }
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
