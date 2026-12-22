import type { CodeFix } from "@/features/intellisense/lib/protocol";

import {
  LINT_REQUEST_PATH,
  LINT_RESPONSE_PATH,
  LINT_SERVER,
  LINT_SERVER_PATH,
  lintMarker,
  type LintMessage,
  type LintRequest,
  type LintResponse,
} from "./lint-server";

/** The first answer includes loading ESLint and the project's plugins. */
const ANSWER_TIMEOUT_MS = 30_000;
/** ESLint and its plugins take memory, so they go when nothing asks. */
const IDLE_MS = 5 * 60_000;
/** Long enough to hold a marker cut in two by the stream. */
const OUTPUT_TAIL = 200;

export interface LintProblem {
  /** Offsets into the text, with \n line breaks. */
  from: number;
  to: number;
  /** 1-based. */
  line: number;
  column: number;
  severity: "error" | "warning";
  message: string;
  /** e.g. "no-unused-vars"; empty for ESLint's own notes. */
  rule: string;
  fixes: CodeFix[];
}

export interface LintProcess {
  input: WritableStream<string>;
  output: ReadableStream<string>;
  exit: Promise<number>;
  kill: () => void;
}

/** The project's container, as far as the linter needs it. */
export interface LintHost {
  /** The container's files, or null before its packages are installed. */
  installedFiles: () => {
    readFile: (path: string) => Promise<string>;
  } | null;
  writeToolFile: (path: string, content: string) => Promise<void>;
  startTool: (script: string) => Promise<LintProcess>;
}

export interface SourceFile {
  path: string;
  text: string;
}

interface Server {
  process: LintProcess;
  writer: WritableStreamDefaultWriter<string>;
  /** Called with everything printed lately, on each print. */
  onOutput: ((tail: string) => void) | null;
}

const toProblems = (text: string, messages: LintMessage[]): LintProblem[] => {
  const starts = [0];
  for (let at = text.indexOf("\n"); at !== -1; at = text.indexOf("\n", at + 1))
    starts.push(at + 1);
  const offset = (line: number, column: number) =>
    Math.min((starts[line - 1] ?? text.length) + column - 1, text.length);
  const toFix = (
    title: string,
    { range, text }: { range: [number, number]; text: string },
  ) => ({
    title,
    edits: [{ from: range[0], to: range[1], text }],
  });

  return messages.map((message) => {
    const rule = message.ruleId ?? "";
    const from = offset(message.line, message.column);
    const to =
      message.endLine && message.endColumn
        ? offset(message.endLine, message.endColumn)
        : from;
    return {
      from,
      to: Math.max(from, to),
      line: message.line,
      column: message.column,
      severity: message.severity === 2 ? "error" : "warning",
      message: message.message,
      rule,
      fixes: [
        ...(message.fix ? [toFix(`Fix ${rule}`.trim(), message.fix)] : []),
        ...(message.suggestions ?? []).map(({ desc, fix }) => toFix(desc, fix)),
      ],
    };
  });
};

/**
 * Runs the project's own ESLint, with its own configuration, in the project's
 * container. It never starts a container: until one has the packages, and in a
 * project without ESLint, every answer is null.
 */
export class Linter {
  private server: Server | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private nextId = 1;
  private idle: ReturnType<typeof setTimeout> | null = null;
  private readonly listeners = new Set<() => void>();
  /** The last answer for each file, or the one on its way. */
  private readonly cache = new Map<
    string,
    { text: string; result: Promise<LintProblem[] | null> }
  >();
  /** Why ESLint couldn't start; null when it can, or isn't there. */
  failure: string | null = null;

  constructor(
    private readonly host: LintHost,
    private readonly timeoutMs = ANSWER_TIMEOUT_MS,
  ) {}

  /** Called when earlier answers no longer hold. */
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** The problems in one file's text; the same text is only checked once. */
  lint = (path: string, text: string) => {
    const known = this.cache.get(path);
    if (known?.text === text) return known.result;
    const result = this.lintFiles([{ path, text }], () => {
      // Typing went on while this one waited for its turn.
      const latest = this.cache.get(path);
      return !latest || latest.text === text;
    }).then((results) => results?.[0] ?? null);
    this.cache.set(path, { text, result });
    return result;
  };

  /** Problems per file, in order; null when they can't be checked. */
  lintFiles = (
    files: SourceFile[],
    wanted: () => boolean = () => true,
  ): Promise<LintProblem[][] | null> => {
    const result = this.queue.then(async () => {
      if (!wanted() || files.length === 0) return null;
      try {
        return await this.ask(files);
      } catch (error) {
        this.stop();
        console.warn("[lint] ESLint stopped", error);
        return null;
      }
    });
    this.queue = result;
    return result;
  };

  /** Forgets every answer and loads the configuration again when next asked. */
  restart = () => {
    this.stop();
    this.cache.clear();
    this.listeners.forEach((listener) => listener());
  };

  /** Whether an answer was missing that newly installed packages could give. */
  retry = () => {
    if (!this.server) this.restart();
  };

  stop = () => {
    if (this.idle) clearTimeout(this.idle);
    const { server } = this;
    this.server = null;
    try {
      server?.process.kill();
    } catch {
      // Already exited.
    }
  };

  private async ask(files: SourceFile[]): Promise<LintProblem[][] | null> {
    const container = this.host.installedFiles();
    if (!container) return null;
    if (!this.server) {
      const installed = await container
        .readFile("node_modules/eslint/package.json")
        .catch(() => null);
      if (!installed) {
        this.failure = null;
        return null;
      }
      this.server = await this.start();
    }
    const { server } = this;
    const id = this.nextId++;
    await this.host.writeToolFile(
      LINT_REQUEST_PATH,
      JSON.stringify({ id, files } satisfies LintRequest),
    );
    await this.answered(server, id);
    const response = JSON.parse(
      await container.readFile(LINT_RESPONSE_PATH),
    ) as LintResponse;
    this.scheduleStop();
    if ("results" in response) {
      this.failure = null;
      return response.results.map((messages, index) =>
        toProblems(files[index].text, messages),
      );
    }
    this.stop();
    this.failure = "error" in response ? response.error : null;
    return null;
  }

  private async start(): Promise<Server> {
    await this.host.writeToolFile(LINT_SERVER_PATH, LINT_SERVER);
    const process = await this.host.startTool(LINT_SERVER_PATH);
    const server: Server = {
      process,
      writer: process.input.getWriter(),
      onOutput: null,
    };
    let tail = "";
    process.output
      .pipeTo(
        new WritableStream({
          write: (chunk) => {
            tail = (tail + chunk).slice(-OUTPUT_TAIL - chunk.length);
            server.onOutput?.(tail);
            tail = tail.slice(-OUTPUT_TAIL);
          },
        }),
      )
      .catch(() => undefined);
    return server;
  }

  /** Resolves once the server wrote its response to request `id`. */
  private answered(server: Server, id: number) {
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error("ESLint took too long")),
        this.timeoutMs,
      );
      const settle = (done: () => void) => {
        clearTimeout(timer);
        server.onOutput = null;
        done();
      };
      server.onOutput = (tail) => {
        if (tail.includes(lintMarker(id))) settle(resolve);
      };
      const ended = () => settle(() => reject(new Error("ESLint exited")));
      server.process.exit.then(ended, ended);
      server.writer.write("lint\n").catch(ended);
    });
  }

  private scheduleStop() {
    if (this.idle) clearTimeout(this.idle);
    this.idle = setTimeout(this.stop, IDLE_MS);
  }
}
