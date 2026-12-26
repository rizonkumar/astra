import type { Id } from "../../../../convex/_generated/dataModel";
import type {
  SourceText,
  TsApi,
  TsMethod,
  TsRequest,
  TsResponse,
} from "./protocol";

type FileId = Id<"files">;

export interface ProjectFile {
  id: FileId;
  text: string;
}

/** Where requests go: the worker, or a stand-in in tests. */
export interface IntelPort {
  postMessage: (message: TsRequest) => void;
  terminate: () => void;
  onmessage: ((event: MessageEvent<TsResponse>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
}

/**
 * The page's side of the language service for one project: keeps the worker's
 * files in step with the project and the open editors, and answers requests.
 * An open editor owns its file's text; saved copies of it are ignored.
 */
export class IntelSession {
  private nextId = 1;
  private readonly pending = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (error: Error) => void }
  >();
  private readonly listeners = new Set<() => void>();
  private project = new Map<string, ProjectFile>();
  private paths = new Map<FileId, string>();
  /** The text the worker has, by path. */
  private readonly sent = new Map<string, string>();
  private readonly open = new Map<FileId, number>();
  private failed: Error | null = null;
  /** The worker has the project's files, also when there are none. */
  hasProject = false;
  /** Whose files these are: a thread branch's, or main's when null. */
  branchId: Id<"branches"> | null = null;

  constructor(
    readonly projectId: Id<"projects">,
    private readonly port: IntelPort,
  ) {
    port.onmessage = ({ data }) => {
      const request = this.pending.get(data.id);
      if (!request) return;
      this.pending.delete(data.id);
      if (data.ok) request.resolve(data.result);
      else request.reject(new Error(data.error));
    };
    port.onerror = (event) =>
      this.fail(new Error(event.message || "The TypeScript worker failed"));
  }

  call = <M extends TsMethod>(
    method: M,
    ...args: Parameters<TsApi[M]>
  ): Promise<ReturnType<TsApi[M]>> => {
    if (this.failed) return Promise.reject(this.failed);
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, {
        resolve: resolve as (value: unknown) => void,
        reject,
      });
      this.port.postMessage({ id, method, args });
    });
  };

  /** Called after the worker's files changed, so answers may differ now. */
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  pathOf = (fileId: FileId) => this.paths.get(fileId) ?? null;
  fileAt = (path: string) => this.project.get(path)?.id ?? null;
  /** Every file the worker has, by path. */
  allPaths = () => [...this.project.keys()];

  /** The file's text as it is now, with an open editor's unsaved edits. */
  textOf = (path: string) => this.sent.get(path) ?? null;

  /** Takes the project's saved files (as a branch has them), sending what changed. */
  setProject = (
    files: Map<string, ProjectFile>,
    branchId: Id<"branches"> | null = null,
  ) => {
    const isNew = !this.hasProject || this.branchId !== branchId;
    this.hasProject = true;
    this.branchId = branchId;
    const changes: SourceText[] = [];
    // An open editor's text goes along when its file is renamed or moved.
    const typed = new Map<FileId, string>();
    for (const id of this.open.keys()) {
      const text = this.sent.get(this.paths.get(id) ?? "");
      if (text !== undefined) typed.set(id, text);
    }
    for (const [path] of this.project) {
      if (!files.has(path)) {
        this.sent.delete(path);
        changes.push({ path, text: null });
      }
    }
    for (const [path, { id, text }] of files) {
      const previous = this.project.get(path);
      const known = this.sent.get(path);
      // Compared with the last saved text, not the sent one: an editor that
      // just closed may be ahead of a save that is still on its way.
      if (known !== undefined && previous?.text === text) continue;
      if (known !== undefined && this.open.has(id)) continue;
      if (known === text) continue;
      const current = typed.get(id) ?? text;
      this.sent.set(path, current);
      changes.push({ path, text: current });
    }
    this.project = files;
    this.paths = new Map([...files].map(([path, { id }]) => [id, path]));
    if (changes.length > 0) this.send(changes);
    // Another branch can have the very same files.
    else if (isNew) this.notify();
  };

  /** Marks the file as open in an editor until the returned function runs. */
  hold = (fileId: FileId) => {
    this.open.set(fileId, (this.open.get(fileId) ?? 0) + 1);
    return () => {
      const count = (this.open.get(fileId) ?? 1) - 1;
      if (count > 0) this.open.set(fileId, count);
      else this.open.delete(fileId);
    };
  };

  /** Sends an editor's text; returns the file's path, or null if it isn't known yet. */
  sync = (fileId: FileId, text: string) => {
    const path = this.pathOf(fileId);
    if (path && this.sent.get(path) !== text) {
      this.sent.set(path, text);
      this.send([{ path, text }]);
    }
    return path;
  };

  setPackages = async (files: SourceText[], complete: boolean) => {
    await this.call("setPackages", files, complete);
    this.notify();
  };

  dispose = () => {
    this.fail(new Error("The language service was closed"));
    this.listeners.clear();
    this.port.terminate();
  };

  private send(files: SourceText[]) {
    if (files.length === 0) return;
    // A failure also rejects the request that needs these files.
    this.call("setFiles", files).catch(() => undefined);
    this.notify();
  }

  private notify() {
    this.listeners.forEach((listener) => listener());
  }

  private fail(error: Error) {
    this.failed = error;
    for (const { reject } of this.pending.values()) reject(error);
    this.pending.clear();
  }
}

export const createIntelSession = (projectId: Id<"projects">) =>
  new IntelSession(
    projectId,
    new Worker(new URL("./ts.worker.ts", import.meta.url), {
      type: "module",
      name: "typescript",
    }) as IntelPort,
  );
