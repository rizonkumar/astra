/**
 * Two-way folder sync for one project ("Sync to folder"). Flint changes (the
 * user's or the agent's) are written to the picked folder after a short
 * pause; changes made on disk come in when the tab regains focus or on "Pull
 * from disk". A path changed in both places since the last sync becomes a
 * conflict the user resolves. One engine per project, shared by the status
 * bar, the project menu and the command palette through `useFolderSyncStore`.
 */
import type { ConvexReactClient } from "convex/react";
import { create } from "zustand";

import { MAX_TEXT_BYTES } from "@/features/projects/lib/file-limits";
import type { IgnoreMatcher } from "@/features/projects/lib/local-folder/gitignore";

import { api } from "../../../../convex/_generated/api";
import type { Doc, Id } from "../../../../convex/_generated/dataModel";
import {
  decodeText,
  deleteDisk,
  isIgnoredPath,
  listDisk,
  loadIgnore,
  pickFolder,
  queryWritePermission,
  requestWritePermission,
  statDisk,
  writeDisk,
  type DiskFile,
} from "./disk";
import {
  deleteSyncRecord,
  loadSyncRecord,
  saveSyncRecord,
  type SyncRecord,
} from "./handle-store";
import { blobKey, textKey } from "./hash";
import {
  changedInFlint,
  planSync,
  type ConflictReason,
  type SyncAction,
} from "./plan";
import { isFolderSyncSupported } from "./support";

/** Quiet time after the last Flint change before writing to disk. */
const PUSH_DEBOUNCE_MS = 700;
/** Focus pulls closer together than this are skipped. */
const FOCUS_PULL_GAP_MS = 3000;
const FILES_PER_BATCH = 25;
/** Marks "the file doesn't exist" in the stale map. */
const MISSING = "∅";

export type FolderSyncStatus =
  | "loading"
  | "unsupported"
  | "off"
  | "needs-permission"
  | "syncing"
  | "pending"
  | "synced"
  | "conflict"
  | "error";

export interface SyncConflict {
  path: string;
  reason: ConflictReason;
  /** Text on each side; null when that side deleted it, undefined for binaries. */
  flintText?: string | null;
  diskText?: string | null;
}

export interface FolderSyncView {
  status: FolderSyncStatus;
  /** The connected folder's name, also while sync is off. */
  folderName: string | null;
  enabled: boolean;
  /** Flint changes not on disk yet. */
  pending: number;
  conflicts: SyncConflict[];
  error: string | null;
  lastSyncedAt: number | null;
}

const LOADING_VIEW: FolderSyncView = {
  status: "loading",
  folderName: null,
  enabled: false,
  pending: 0,
  conflicts: [],
  error: null,
  lastSyncedAt: null,
};

export const useFolderSyncStore = create<{
  views: Record<string, FolderSyncView>;
  /** Project whose conflict dialog is open. */
  conflictsOpen: string | null;
  setConflictsOpen: (projectId: string | null) => void;
}>((set) => ({
  views: {},
  conflictsOpen: null,
  setConflictsOpen: (conflictsOpen) => set({ conflictsOpen }),
}));

export const useFolderSyncView = (projectId: string) =>
  useFolderSyncStore((state) => state.views[projectId] ?? LOADING_VIEW);

interface FlintFile {
  key: string;
  fileId: Id<"files">;
  content?: string;
  storageId?: Id<"_storage">;
}

/** Path of every file in a flat `files` list. */
const toFlintMap = (docs: Doc<"files">[]) => {
  const byId = new Map(docs.map((doc) => [doc._id, doc]));
  const map = new Map<string, FlintFile>();
  for (const doc of docs) {
    if (doc.type !== "file") continue;
    const names = [doc.name];
    let parentId = doc.parentId;
    let orphan = false;
    while (parentId) {
      const parent = byId.get(parentId);
      if (!parent) {
        orphan = true;
        break;
      }
      names.unshift(parent.name);
      parentId = parent.parentId;
    }
    if (orphan) continue;
    map.set(names.join("/"), {
      key: doc.storageId ? blobKey(doc.storageId) : textKey(doc.content ?? ""),
      fileId: doc._id,
      content: doc.storageId ? undefined : (doc.content ?? ""),
      storageId: doc.storageId,
    });
  }
  return map;
};

const describeError = (error: unknown) => {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotFoundError") {
    return "The folder was moved or deleted. Choose it again.";
  }
  if (name === "NoModificationAllowedError" || name === "InvalidStateError") {
    return "A file in the folder is locked by another app. Close it and retry.";
  }
  if (name === "QuotaExceededError") return "The disk is full.";
  return "Couldn't sync with the folder. Retry, or choose the folder again.";
};

const isPermissionError = (error: unknown) =>
  error instanceof DOMException &&
  (error.name === "NotAllowedError" || error.name === "SecurityError");

export class FolderSyncEngine {
  private record: SyncRecord | null = null;
  private permission: PermissionState | null = null;
  private flint = new Map<string, FlintFile>();
  private ignore: IgnoreMatcher = () => false;
  /** Paths pulled into Flint whose old Flint key may still be showing. */
  private stale = new Map<string, string>();
  private conflicts = new Map<string, SyncConflict>();
  private queue: Promise<void> = Promise.resolve();
  private running = 0;
  private pushTimer: ReturnType<typeof setTimeout> | null = null;
  private lastFullSync = 0;
  private error: string | null = null;
  private loaded = false;
  private disposed = false;
  private hasFlintFiles = false;

  constructor(
    readonly projectId: Id<"projects">,
    private readonly convex: ConvexReactClient,
  ) {}

  /* ───────────────────────────── lifecycle ───────────────────────────── */

  async init() {
    if (!isFolderSyncSupported()) {
      this.loaded = true;
      this.publish();
      return;
    }
    try {
      this.record = await loadSyncRecord(this.projectId);
      if (this.record) {
        this.permission = await queryWritePermission(this.record.handle);
      }
    } catch {
      this.record = null;
    }
    this.loaded = true;
    this.publish();
    if (this.active) {
      this.ignore = await loadIgnore(this.record!.handle);
      this.enqueue(() => this.fullSync());
    }
  }

  dispose() {
    this.disposed = true;
    if (this.pushTimer) clearTimeout(this.pushTimer);
  }

  /** True when the folder exists for this project (sync on or off). */
  get hasFolder() {
    return this.record !== null;
  }

  private get active() {
    return Boolean(this.record?.enabled && this.permission === "granted");
  }

  /* ───────────────────────────── inputs ───────────────────────────── */

  setFlintFiles(docs: Doc<"files">[]) {
    this.flint = toFlintMap(docs);
    this.hasFlintFiles = true;
    for (const [path, staleKey] of this.stale) {
      if ((this.flint.get(path)?.key ?? MISSING) !== staleKey) {
        this.stale.delete(path);
      }
    }
    this.publish();
    if (this.active) this.schedulePush();
  }

  onFocus() {
    if (!this.active || this.running > 0) return;
    if (Date.now() - this.lastFullSync < FOCUS_PULL_GAP_MS) return;
    this.enqueue(() => this.fullSync());
  }

  /* ───────────────────────────── actions ───────────────────────────── */

  /** Turns sync on: asks for write access (or a folder) first. Call from a click. */
  async turnOn() {
    if (!this.record) return this.chooseFolder();
    const permission = await requestWritePermission(this.record.handle);
    this.permission = permission;
    if (permission !== "granted") {
      this.publish();
      return;
    }
    this.record = { ...this.record, enabled: true };
    await saveSyncRecord(this.projectId, this.record);
    this.ignore = await loadIgnore(this.record.handle);
    this.error = null;
    this.publish();
    this.enqueue(() => this.fullSync());
  }

  /** "Reconnect folder" after a reload: the same as turning on. */
  reconnect() {
    return this.turnOn();
  }

  /** Picks a folder to sync with (a new one, or the first for this project). */
  async chooseFolder() {
    let handle: FileSystemDirectoryHandle;
    try {
      handle = await pickFolder();
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      throw error;
    }
    const same = this.record
      ? await this.record.handle.isSameEntry(handle)
      : false;
    this.record = {
      handle,
      enabled: true,
      // Another folder: nothing is known about it yet.
      snapshot: same && this.record ? this.record.snapshot : {},
    };
    this.conflicts.clear();
    this.permission = "granted";
    await saveSyncRecord(this.projectId, this.record);
    this.ignore = await loadIgnore(handle);
    this.error = null;
    this.publish();
    this.enqueue(() => this.fullSync());
  }

  async turnOff() {
    if (!this.record) return;
    if (this.pushTimer) clearTimeout(this.pushTimer);
    this.record = { ...this.record, enabled: false };
    await saveSyncRecord(this.projectId, this.record);
    this.publish();
  }

  /** Forgets the folder for this project. Files on disk stay. */
  async disconnect() {
    if (this.pushTimer) clearTimeout(this.pushTimer);
    this.record = null;
    this.conflicts.clear();
    this.error = null;
    await deleteSyncRecord(this.projectId);
    this.publish();
  }

  /** "Pull from disk": asks for access if needed, then a full sync. */
  async pullNow() {
    if (!this.record) return;
    if (!this.active) {
      await this.turnOn();
      return;
    }
    this.enqueue(() => this.fullSync());
    await this.queue;
  }

  /** Resolves a conflict by keeping one side. */
  resolve(path: string, keep: "flint" | "disk") {
    const conflict = this.conflicts.get(path);
    if (!conflict || !this.record) return;
    this.enqueue(async () => {
      const root = this.record!.handle;
      if (keep === "flint") {
        if (this.flint.has(path)) await this.pushFile(path);
        else {
          await deleteDisk(root, path);
          delete this.record!.snapshot[path];
        }
      } else {
        const disk = await statDisk(root, path);
        if (disk) await this.pullFiles([disk], []);
        else await this.pullFiles([], [path]);
      }
      this.conflicts.delete(path);
      await this.save();
    });
  }

  /* ───────────────────────────── sync ───────────────────────────── */

  private schedulePush() {
    if (this.pushTimer) clearTimeout(this.pushTimer);
    this.pushTimer = setTimeout(() => {
      this.pushTimer = null;
      this.enqueue(() => this.pushChanges());
    }, PUSH_DEBOUNCE_MS);
  }

  private enqueue(task: () => Promise<void>) {
    this.running += 1;
    this.publish();
    this.queue = this.queue
      .then(async () => {
        if (this.disposed) return;
        await task();
        this.error = null;
      })
      .catch((error: unknown) => {
        if (isPermissionError(error)) {
          this.permission = "prompt";
        } else {
          this.error = describeError(error);
        }
      })
      .finally(() => {
        this.running -= 1;
        this.publish();
      });
  }

  /** Flint paths that sync handles (ignored ones never touch the disk). */
  private syncableFlint() {
    const map = new Map<string, FlintFile>();
    for (const [path, file] of this.flint) {
      if (!isIgnoredPath(path, this.ignore)) map.set(path, file);
    }
    return map;
  }

  /** Flint changes waiting to be written. */
  private pendingPaths() {
    if (!this.record || !this.hasFlintFiles) return [];
    const paths = changedInFlint(this.record.snapshot, this.syncableFlint());
    return [...paths].filter(
      (path) =>
        !this.conflicts.has(path) &&
        !isIgnoredPath(path, this.ignore) &&
        this.stale.get(path) !== (this.flint.get(path)?.key ?? MISSING),
    );
  }

  private async pushChanges() {
    if (!this.active || !this.hasFlintFiles) return;
    const root = this.record!.handle;
    const paths = this.pendingPaths();
    if (paths.length === 0) return;
    const disk = new Map<string, DiskFile>();
    for (const path of paths) {
      const stat = await statDisk(root, path);
      if (stat) disk.set(path, stat);
    }
    await this.apply(
      planSync({
        snapshot: this.record!.snapshot,
        flint: this.syncableFlint(),
        disk,
        paths,
      }),
      disk,
    );
  }

  private async fullSync() {
    if (!this.active || !this.hasFlintFiles) return;
    this.lastFullSync = Date.now();
    const root = this.record!.handle;
    this.ignore = await loadIgnore(root);
    const disk = await listDisk(root, this.ignore);
    const actions = planSync({
      snapshot: this.record!.snapshot,
      flint: this.syncableFlint(),
      disk,
    }).filter(
      (action) =>
        !this.conflicts.has(action.path) &&
        this.stale.get(action.path) !==
          (this.flint.get(action.path)?.key ?? MISSING),
    );
    await this.apply(actions, disk);
    this.record!.lastSyncedAt = Date.now();
    await this.save();
  }

  private async apply(actions: SyncAction[], disk: Map<string, DiskFile>) {
    const root = this.record!.handle;
    const snapshot = this.record!.snapshot;
    const pulls: DiskFile[] = [];
    const deletes: string[] = [];

    for (const action of actions) {
      const { path } = action;
      switch (action.kind) {
        case "push":
          await this.pushFile(path);
          break;
        case "deleteDisk":
          await deleteDisk(root, path);
          delete snapshot[path];
          break;
        case "pull":
          pulls.push(disk.get(path)!);
          break;
        case "deleteFlint":
          deletes.push(path);
          break;
        case "forget":
          delete snapshot[path];
          break;
        case "compare":
          await this.compare(path, disk.get(path)!);
          break;
        case "conflict":
          await this.addConflict(path, action.reason, disk.get(path));
          break;
      }
    }
    await this.pullFiles(pulls, deletes);
    if (actions.length > 0) await this.save();
  }

  /** Same content on both sides records it as synced; otherwise a conflict. */
  private async compare(path: string, disk: DiskFile) {
    const flint = this.flint.get(path)!;
    const bytes = new Uint8Array(await disk.file.arrayBuffer());
    const text = decodeText(bytes);
    const same =
      text !== null ? flint.key === textKey(text) : Boolean(flint.storageId);
    // Binaries on both sides with no history: keep Flint's without asking.
    if (same && text === null) {
      await this.pushFile(path);
      return;
    }
    if (same) {
      this.record!.snapshot[path] = {
        flint: flint.key,
        mtime: disk.mtime,
        size: disk.size,
      };
      return;
    }
    await this.addConflict(path, "both-changed", disk);
  }

  private async addConflict(
    path: string,
    reason: ConflictReason,
    disk: DiskFile | undefined,
  ) {
    const flint = this.flint.get(path);
    let diskText: string | null | undefined = null;
    if (disk) {
      diskText =
        decodeText(new Uint8Array(await disk.file.arrayBuffer())) ?? undefined;
    }
    this.conflicts.set(path, {
      path,
      reason,
      flintText: flint ? flint.content : null,
      diskText,
    });
  }

  /** Writes Flint's version of a file to disk and records it. */
  private async pushFile(path: string) {
    const flint = this.flint.get(path);
    if (!flint) return;
    let data: string | Blob;
    if (flint.storageId) {
      const url = await this.convex.query(api.files.getFileUrl, {
        id: flint.fileId,
      });
      if (!url) return;
      const response = await fetch(url);
      if (!response.ok) throw new Error(`Couldn't download ${path}`);
      data = await response.blob();
    } else {
      data = flint.content ?? "";
    }
    const written = await writeDisk(this.record!.handle, path, data);
    this.record!.snapshot[path] = {
      flint: flint.key,
      mtime: written.mtime,
      size: written.size,
    };
  }

  /** Brings disk files (and disk deletions) into Flint, in batches. */
  private async pullFiles(files: DiskFile[], deletes: string[]) {
    const snapshot = this.record!.snapshot;
    type Entry = { path: string } & (
      { content: string } | { storageId: Id<"_storage"> }
    );
    const entries: { entry: Entry; key: string; disk: DiskFile }[] = [];

    for (const disk of files) {
      const bytes = new Uint8Array(await disk.file.arrayBuffer());
      const text = decodeText(bytes);
      if (text !== null && bytes.byteLength > MAX_TEXT_BYTES) continue;
      if (text !== null) {
        entries.push({
          entry: { path: disk.path, content: text },
          key: textKey(text),
          disk,
        });
        continue;
      }
      const uploadUrl = await this.convex.mutation(
        api.files.generateUploadUrl,
        {
          projectId: this.projectId,
        },
      );
      const response = await fetch(uploadUrl, {
        method: "POST",
        headers: {
          "Content-Type": disk.file.type || "application/octet-stream",
        },
        body: disk.file,
      });
      if (!response.ok) throw new Error(`Couldn't upload ${disk.path}`);
      const { storageId } = (await response.json()) as {
        storageId: Id<"_storage">;
      };
      entries.push({
        entry: { path: disk.path, storageId },
        key: blobKey(storageId),
        disk,
      });
    }

    const work = [
      ...entries.map((item) => ({ type: "write" as const, item })),
      ...deletes.map((path) => ({ type: "delete" as const, path })),
    ];
    for (let start = 0; start < work.length; start += FILES_PER_BATCH) {
      const batch = work.slice(start, start + FILES_PER_BATCH);
      await this.convex.mutation(api.localImport.syncFromDisk, {
        projectId: this.projectId,
        entries: batch.flatMap((job) =>
          job.type === "write" ? [job.item.entry] : [],
        ),
        deletes: batch.flatMap((job) =>
          job.type === "delete" ? [job.path] : [],
        ),
      });
      for (const job of batch) {
        if (job.type === "write") {
          const { entry, key, disk } = job.item;
          this.stale.set(
            entry.path,
            this.flint.get(entry.path)?.key ?? MISSING,
          );
          snapshot[entry.path] = {
            flint: key,
            mtime: disk.mtime,
            size: disk.size,
          };
        } else {
          this.stale.set(job.path, this.flint.get(job.path)?.key ?? MISSING);
          delete snapshot[job.path];
        }
      }
    }
  }

  private async save() {
    if (!this.record || this.disposed) return;
    await saveSyncRecord(this.projectId, this.record);
  }

  /* ───────────────────────────── view ───────────────────────────── */

  private publish() {
    if (this.disposed) return;
    const view = this.view();
    useFolderSyncStore.setState((state) => ({
      views: { ...state.views, [this.projectId]: view },
    }));
  }

  private view(): FolderSyncView {
    if (!this.loaded) return LOADING_VIEW;
    const pending = this.pendingPaths().length;
    const conflicts = [...this.conflicts.values()];
    const base = {
      folderName: this.record?.handle.name ?? null,
      enabled: this.record?.enabled ?? false,
      pending,
      conflicts,
      error: this.error,
      lastSyncedAt: this.record?.lastSyncedAt ?? null,
    };
    const status: FolderSyncStatus = !isFolderSyncSupported()
      ? "unsupported"
      : !this.record?.enabled
        ? "off"
        : this.permission !== "granted"
          ? "needs-permission"
          : conflicts.length > 0
            ? "conflict"
            : this.error
              ? "error"
              : this.running > 0
                ? "syncing"
                : pending > 0
                  ? "pending"
                  : "synced";
    return { ...base, status };
  }
}

/** One engine per project for the life of the tab. */
const engines = new Map<string, FolderSyncEngine>();

export const getFolderSyncEngine = (
  projectId: Id<"projects">,
  convex: ConvexReactClient,
) => {
  let engine = engines.get(projectId);
  if (!engine) {
    engine = new FolderSyncEngine(projectId, convex);
    engines.set(projectId, engine);
    void engine.init();
  }
  return engine;
};

export const findFolderSyncEngine = (projectId: string) =>
  engines.get(projectId) ?? null;
