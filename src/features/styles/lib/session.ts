import type { Id } from "../../../../convex/_generated/dataModel";
import type {
  StyleApi,
  StyleMethod,
  StyleRequest,
  StyleResponse,
  StyleText,
} from "./protocol";
import { isCssFile, type TailwindSetup } from "./style-files";

type FileId = Id<"files">;

/** After a crash, or a theme that didn't download: longer each time. */
const RETRY_BASE_MS = 3_000;
const MAX_RETRIES = 4;

/** The page's side of the CSS and Tailwind worker, for one project. */
export class StyleSession {
  private nextId = 1;
  private readonly pending = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (error: Error) => void }
  >();
  private readonly listeners = new Set<() => void>();
  private files = new Map<FileId, StyleText>();
  private setup: TailwindSetup = null;
  private sent = "";
  private failed: Error | null = null;
  private worker: Worker;
  private retries = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly start: () => Worker) {
    this.worker = this.connect();
  }

  private connect() {
    const worker = this.start();
    worker.onmessage = ({ data }: MessageEvent<StyleResponse>) => {
      const request = this.pending.get(data.id);
      if (!request) return;
      this.pending.delete(data.id);
      if (data.ok) request.resolve(data.result);
      else request.reject(new Error(data.error));
    };
    worker.onerror = (event) => {
      this.fail(new Error(event.message || "The CSS worker failed"));
      worker.terminate();
      this.retryLater(() => {
        this.failed = null;
        this.worker = this.connect();
      });
    };
    return worker;
  }

  /** Sends the project again after a pause, a few times at most. */
  private retryLater(prepare?: () => void) {
    if (this.retryTimer || this.retries >= MAX_RETRIES) return;
    this.retries += 1;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      prepare?.();
      this.sent = "";
      void this.setProject(this.files, this.setup);
    }, RETRY_BASE_MS * this.retries);
  }

  call = <M extends StyleMethod>(
    method: M,
    ...args: Parameters<StyleApi[M]>
  ): Promise<Awaited<ReturnType<StyleApi[M]>>> => {
    if (this.failed) return Promise.reject(this.failed);
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, {
        resolve: resolve as (value: unknown) => void,
        reject,
      });
      this.worker.postMessage({ id, method, args } satisfies StyleRequest);
    });
  };

  /** Called when answers may differ now: a stylesheet or a file changed. */
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  fileOf = (fileId: FileId) => this.files.get(fileId) ?? null;

  /** The project's stylesheets by path. */
  sheets = (): ReadonlyMap<string, string> =>
    new Map(
      [...this.files.values()]
        .filter(({ path }) => isCssFile(path))
        .map(({ path, text }) => [path, text]),
    );

  setProject = async (files: Map<FileId, StyleText>, setup: TailwindSetup) => {
    this.files = files;
    this.setup = setup;
    const sheets = [...files.values()].filter(({ path }) => isCssFile(path));
    const key = JSON.stringify([setup, sheets]);
    if (key !== this.sent) {
      this.sent = key;
      await this.call("setProject", sheets, setup).catch(() => {
        // After a crash the new worker sends it.
        if (!this.failed) this.retryLater();
      });
    }
    this.listeners.forEach((listener) => listener());
  };

  dispose = () => {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.fail(new Error("The CSS service was closed"));
    this.listeners.clear();
    this.worker.terminate();
  };

  private fail(error: Error) {
    this.failed = error;
    for (const { reject } of this.pending.values()) reject(error);
    this.pending.clear();
  }
}

export const createStyleSession = () =>
  new StyleSession(
    () =>
      new Worker(new URL("./style.worker.ts", import.meta.url), {
        type: "module",
        name: "styles",
      }),
  );
