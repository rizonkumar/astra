import type {
  Unsubscribe,
  WebContainer,
  WebContainerProcess,
} from "@webcontainer/api";

import type { Doc, Id } from "../../../../convex/_generated/dataModel";
import {
  buildFileTree,
  parentPath,
  snapshotFiles,
  type MountedEntry,
} from "./file-tree";
import { getWebContainer, teardownWebContainer } from "./webcontainer";

export const DEFAULT_INSTALL_COMMAND = "npm install";
export const DEFAULT_DEV_COMMAND = "npm run dev";

/** Keep the replay buffer bounded; long dev sessions can print a lot. */
const MAX_OUTPUT_LENGTH = 200_000;

export type PreviewStatus =
  "idle" | "booting" | "installing" | "starting" | "running" | "error";

export interface PreviewState {
  status: PreviewStatus;
  previewUrl: string | null;
  error: string | null;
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
};

const unquote = (token: string) => token.replace(/^(["'])(.*)\1$/, "$2");

/** Splits `a && b "c d"` into argv lists: `[["a"], ["b", "c d"]]`. */
export const parseCommand = (command: string) =>
  command
    .split("&&")
    .map((segment) =>
      (segment.match(/"[^"]*"|'[^']*'|\S+/g) ?? []).map(unquote),
    )
    .filter((argv) => argv.length > 0);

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

  /** Boots on first call; afterwards only syncs the latest files. */
  start = (files: Doc<"files">[]) => {
    if (this.state.status === "idle") {
      this.files = files;
      void this.boot(this.run);
    } else {
      this.sync(files);
    }
  };

  restart = (settings?: PreviewSettings) => {
    if (settings) this.configure(settings);
    this.reset();
    this.clearOutput();
    void this.boot(this.run);
  };

  /** Kills processes, tears the container down and returns to `idle`. */
  reset = () => {
    this.run++;
    this.processes.forEach((process) => process.kill());
    this.processes = [];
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
        this.writeOutput(`\n[flint] File sync failed: ${errorMessage(error)}\n`),
      );
  };

  private setState(patch: Partial<PreviewState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((listener) => listener());
  }

  private fail(message: string) {
    this.setState({ status: "error", error: message, previewUrl: null });
    this.writeOutput(`\n[flint] ${message}\n`);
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
          if (isCurrent())
            this.setState({ status: "running", previewUrl: url });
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
      );

      const snapshot = snapshotFiles(this.files);
      await container.mount(buildFileTree(snapshot.values()));
      if (!isCurrent()) return;
      this.mounted = snapshot;
      this.container = container;
      this.sync(this.files);

      this.setState({ status: "installing" });
      const install = this.settings.installCommand || DEFAULT_INSTALL_COMMAND;
      await this.runToCompletion(run, container, parseCommand(install));
      if (!isCurrent()) return;

      this.setState({ status: "starting" });
      const dev = parseCommand(this.settings.devCommand || DEFAULT_DEV_COMMAND);
      const server = dev.pop();
      if (!server) throw new Error("The dev command is empty");
      await this.runToCompletion(run, container, dev);
      if (!isCurrent()) return;

      const process = await this.spawn(run, container, server);
      void process.exit.then((code) => {
        if (isCurrent()) this.fail(`Dev server exited with code ${code}`);
      });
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
    this.writeOutput(`\n$ ${[command, ...args].join(" ")}\n`);
    const process = await container.spawn(command, args);
    this.processes.push(process);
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

  private async applyDiff(container: WebContainer, files: Doc<"files">[]) {
    if (container !== this.container) return;
    const next = snapshotFiles(files);

    for (const [id, entry] of this.mounted) {
      if (next.get(id)?.path !== entry.path) {
        await container.fs.rm(entry.path, { recursive: true, force: true });
      }
    }

    for (const [id, entry] of next) {
      const previous = this.mounted.get(id);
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
    }

    this.mounted = next;
  }
}
