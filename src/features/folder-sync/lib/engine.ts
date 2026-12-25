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

import { buildPaths } from "@/lib/file-paths";
import type { IgnoreMatcher } from "@/features/projects/lib/local-folder/gitignore";

import { api } from "../../../../convex/_generated/api";
import type { Doc, Id } from "../../../../convex/_generated/dataModel";
import {
  decodeText,
  deleteDisk,
  isIgnoredPath,
  isSafePath,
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

/** Keys already computed, so an update re-hashes only files that changed. */
type KeyCache = Map<
  Id<"files">,
  { updatedAt: number; storageId?: Id<"_storage">; key: string }
>;

/**
 * Path of every file in a flat `files` list. Orphans, cycles and paths sync
 * must not touch (`..`, empty or NUL segments) are left out.
 */
export const toFlintMap = (docs: Doc<"files">[], cache?: KeyCache) => {
  const paths = buildPaths(docs);
  const map = new Map<string, FlintFile>();
  const live = new Set<Id<"files">>();
  for (const doc of docs) {
    const path = paths.get(doc._id);
    if (doc.type !== "file" || path === undefined || !isSafePath(path))
      continue;
    live.add(doc._id);
    const cached = cache?.get(doc._id);
    let key: string;
    if (
      cached &&
      cached.updatedAt === doc.updatedAt &&
      cached.storageId === doc.storageId
    ) {
      key = cached.key;
    } else {
      key = doc.storageId ? blobKey(doc.storageId) : textKey(doc.content ?? "");
      cache?.set(doc._id, {
        updatedAt: doc.updatedAt,
        storageId: doc.storageId,
        key,
      });
    }
    map.set(path, {
      key,
      fileId: doc._id,
      content: doc.storageId ? undefined : (doc.content ?? ""),
      storageId: doc.storageId,
    });
  }
  if (cache) {
    for (const id of cache.keys()) if (!live.has(id)) cache.delete(id);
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
  private readonly keyCache: KeyCache = new Map();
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
  private hasFlintFiles = false;
  /** A full sync was asked for before Flint's files were here. */
  private owesFullSync = false;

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
    const record = this.record;
    if (record && this.active) {
      this.ignore = await loadIgnore(record.handle);
      void this.enqueue(() => this.fullSync());
    }
  }

  /** Cancels a push that is waiting out its pause (the project was closed). */
  cancelPendingPush() {
    if (this.pushTimer) clearTimeout(this.pushTimer);
    this.pushTimer = null;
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
    this.flint = toFlintMap(docs, this.keyCache);
    this.hasFlintFiles = true;
    for (const [path, staleKey] of this.stale) {
      if ((this.flint.get(path)?.key ?? MISSING) !== staleKey) {
        this.stale.delete(path);
      }
    }
    this.publish();
    if (!this.active) return;
    if (this.owesFullSync) void this.enqueue(() => this.fullSync());
    else this.schedulePush();
  }

  onFocus() {
    if (!this.active || this.running > 0) return;
    if (Date.now() - this.lastFullSync < FOCUS_PULL_GAP_MS) return;
    void this.enqueue(() => this.fullSync());
  }

  /* ───────────────────────────── actions ───────────────────────────── */

  /**
   * Turns sync on: asks for write access (or a folder) first. Call from a
   * click. The prompt runs at once (it needs the click's user activation);
   * the state change then waits its turn behind any sync in flight.
   */
  async turnOn() {
    const record = this.record;
    if (!record) return this.chooseFolder();
    const permission = await requestWritePermission(record.handle);
    await this.enqueue(async () => {
      // The folder may have been changed or disconnected while the prompt was up.
      if (this.record?.handle !== record.handle) return;
      this.permission = permission;
      if (permission !== "granted") return;
      this.record = { ...this.record, enabled: true };
      await saveSyncRecord(this.projectId, this.record);
      this.ignore = await loadIgnore(this.record.handle);
      await this.fullSync();
    });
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
    await this.enqueue(async () => {
      const previous = this.record;
      const same = previous
        ? await previous.handle.isSameEntry(handle).catch(() => false)
        : false;
      const record: SyncRecord = {
        handle,
        enabled: true,
        // Another folder: nothing is known about it yet.
        snapshot: same && previous ? previous.snapshot : {},
      };
      this.record = record;
      this.conflicts.clear();
      this.permission = "granted";
      await saveSyncRecord(this.projectId, record);
      this.ignore = await loadIgnore(handle);
      await this.fullSync();
    });
  }

  async turnOff() {
    this.cancelPendingPush();
    await this.enqueue(async () => {
      if (!this.record) return;
      this.record = { ...this.record, enabled: false };
      await saveSyncRecord(this.projectId, this.record);
    });
  }

  /** Forgets the folder for this project. Files on disk stay. */
  async disconnect() {
    this.cancelPendingPush();
    await this.enqueue(async () => {
      this.record = null;
      this.conflicts.clear();
      // Flint's files aren't followed without a folder. A folder chosen later
      // waits for them, instead of syncing with what they were now.
      this.flint = new Map();
      this.hasFlintFiles = false;
      this.stale.clear();
      await deleteSyncRecord(this.projectId);
    });
  }

  /** "Pull from disk": asks for access if needed, then a full sync. */
  async pullNow() {
    if (!this.record) return;
    if (!this.active) {
      await this.turnOn();
      return;
    }
    await this.enqueue(() => this.fullSync());
  }

  /** Resolves a conflict by keeping one side. */
  resolve(path: string, keep: "flint" | "disk"): Promise<void> {
    return this.enqueue(async () => {
      // Re-checked once the task runs: an earlier resolve (or a sync) may
      // have settled this conflict while it waited in the queue.
      if (!this.conflicts.has(path)) return;
      const record = this.record;
      if (!record) return;
      const root = record.handle;
      if (keep === "flint") {
        if (this.flint.has(path)) await this.pushFile(record, path);
        else {
          await deleteDisk(root, path);
          delete record.snapshot[path];
        }
      } else {
        const disk = await statDisk(root, path);
        if (disk) await this.pullFiles(record, [disk], []);
        else await this.pullFiles(record, [], [path]);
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
      void this.enqueue(() => this.pushChanges());
    }, PUSH_DEBOUNCE_MS);
  }

  /**
   * Runs `task` after everything already queued, so state changes and syncs
   * never overlap. Failures show up as the view's error, not as a rejection.
   */
  private enqueue(task: () => Promise<void>): Promise<void> {
    this.running += 1;
    this.publish();
    const result = this.queue
      .then(async () => {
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
    this.queue = result;
    return result;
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
    const record = this.record;
    if (!record || !this.active || !this.hasFlintFiles) return;
    const root = record.handle;
    const paths = this.pendingPaths();
    if (paths.length === 0) return;
    const disk = new Map<string, DiskFile>();
    for (const path of paths) {
      const stat = await statDisk(root, path);
      if (stat) disk.set(path, stat);
    }
    await this.apply(
      record,
      planSync({
        snapshot: record.snapshot,
        flint: this.syncableFlint(),
        disk,
        paths,
      }),
      disk,
    );
  }

  private async fullSync() {
    const record = this.record;
    if (!record || !this.active) return;
    this.owesFullSync = !this.hasFlintFiles;
    if (this.owesFullSync) return;
    this.lastFullSync = Date.now();
    const root = record.handle;
    this.ignore = await loadIgnore(root);
    const disk = await listDisk(root, this.ignore);
    const actions = planSync({
      snapshot: record.snapshot,
      flint: this.syncableFlint(),
      disk,
    }).filter(
      (action) =>
        !this.conflicts.has(action.path) &&
        this.stale.get(action.path) !==
          (this.flint.get(action.path)?.key ?? MISSING),
    );
    await this.apply(record, actions, disk);
    record.lastSyncedAt = Date.now();
    await this.save();
  }

  private async apply(
    record: SyncRecord,
    actions: SyncAction[],
    disk: Map<string, DiskFile>,
  ) {
    const root = record.handle;
    const snapshot = record.snapshot;
    /** What the actions were planned with; it is replaced, never changed. */
    const planned = this.flint;
    /** The file on disk when it isn't the one the actions were planned with. */
    const changedSince = async (path: string) => {
      const now = await statDisk(root, path);
      const before = disk.get(path);
      return now && (now.mtime !== before?.mtime || now.size !== before.size)
        ? now
        : null;
    };
    const pulls: DiskFile[] = [];
    const deletes: string[] = [];
    // Deletes go first: on a disk that ignores case, `App.tsx` and its new
    // name `app.tsx` are one file. They also clear the way for a file that
    // takes a folder's place, or the other way round.
    const ordered = [
      ...actions.filter(({ kind }) => kind === "deleteDisk"),
      ...actions.filter(({ kind }) => kind !== "deleteDisk"),
    ];
    const deleted = ordered[0]?.kind === "deleteDisk";

    try {
      for (const action of ordered) {
        const { path } = action;
        switch (action.kind) {
          case "push": {
            const edited = await changedSince(path);
            if (edited) await this.compare(record, path, edited);
            else await this.pushFile(record, path);
            break;
          }
          case "deleteDisk": {
            const edited = await changedSince(path);
            if (edited) {
              await this.addConflict(path, "deleted-in-flint", edited);
              break;
            }
            await deleteDisk(root, path);
            delete snapshot[path];
            break;
          }
          case "pull":
            pulls.push(disk.get(path)!);
            break;
          case "deleteFlint":
            deletes.push(path);
            break;
          case "forget":
            delete snapshot[path];
            break;
          case "compare": {
            // What was there may have gone with a delete just now.
            const now = deleted ? await statDisk(root, path) : disk.get(path);
            if (now) await this.compare(record, path, now);
            else await this.pushFile(record, path);
            break;
          }
          case "conflict":
            await this.addConflict(path, action.reason, disk.get(path));
            break;
        }
      }
      await this.pullFiles(record, pulls, deletes, planned);
    } finally {
      // Keep what got done even if a later step failed, so the next sync
      // doesn't redo it or mistake it for a change.
      if (actions.length > 0) await this.save().catch(() => undefined);
    }
  }

  /** Same content on both sides records it as synced; otherwise a conflict. */
  private async compare(record: SyncRecord, path: string, disk: DiskFile) {
    const flint = this.flint.get(path);
    if (!flint) return;
    const bytes = new Uint8Array(await disk.file.arrayBuffer());
    const text = decodeText(bytes);
    let same: boolean;
    // A byte order mark, which only the disk's text comes without, is no edit.
    if (text !== null) {
      same = [text, `\uFEFF${text}`].some((t) => flint.key === textKey(t));
    } else if (flint.storageId) same = await this.sameBlob(flint, bytes);
    else same = false;
    if (same) {
      record.snapshot[path] = {
        flint: flint.key,
        mtime: disk.mtime,
        size: disk.size,
      };
      return;
    }
    await this.addConflict(path, "both-changed", disk);
  }

  /** Whether Flint's stored file has exactly these bytes. */
  private async sameBlob(flint: FlintFile, bytes: Uint8Array) {
    const blob = await this.downloadBlob(flint, flint.key);
    if (!blob || blob.size !== bytes.byteLength) return false;
    const other = new Uint8Array(await blob.arrayBuffer());
    return other.every((byte, index) => byte === bytes[index]);
  }

  private async downloadBlob(flint: FlintFile, label: string) {
    const url = await this.convex.query(api.files.getFileUrl, {
      id: flint.fileId,
    });
    if (!url) return null;
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Couldn't download ${label}`);
    return response.blob();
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
  private async pushFile(record: SyncRecord, path: string) {
    const flint = this.flint.get(path);
    if (!flint) return;
    let data: string | Blob;
    if (flint.storageId) {
      const blob = await this.downloadBlob(flint, path);
      if (!blob) return;
      data = blob;
    } else {
      data = flint.content ?? "";
    }
    const written = await writeDisk(record.handle, path, data);
    record.snapshot[path] = {
      flint: flint.key,
      mtime: written.mtime,
      size: written.size,
    };
  }

  /**
   * Brings disk files (and disk deletions) into Flint, in batches. With
   * `expected`, a file that is no longer as it was there is left alone: the
   * next sync sees that both sides changed.
   */
  private async pullFiles(
    record: SyncRecord,
    files: DiskFile[],
    deletes: string[],
    expected?: ReadonlyMap<string, FlintFile>,
  ) {
    const snapshot = record.snapshot;
    type Entry = { path: string } & (
      { content: string } | { storageId: Id<"_storage"> }
    );
    type Prepared = { entry: Entry; key: string; disk: DiskFile };

    const prepare = async (disk: DiskFile): Promise<Prepared> => {
      const bytes = new Uint8Array(await disk.file.arrayBuffer());
      // Text over the inline limit comes back as null: kept as a binary.
      const text = decodeText(bytes);
      if (text !== null) {
        return {
          entry: { path: disk.path, content: text },
          key: textKey(text),
          disk,
        };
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
      return {
        entry: { path: disk.path, storageId },
        key: blobKey(storageId),
        disk,
      };
    };

    // Until Flint's files catch up, what they still say isn't a change.
    const expect = (path: string, key: string) => {
      const showing = this.flint.get(path)?.key ?? MISSING;
      if (showing !== key) this.stale.set(path, showing);
    };

    const work = [
      ...deletes.map((path) => ({ type: "delete" as const, path })),
      ...files.map((disk) => ({ type: "write" as const, disk })),
    ];
    for (let start = 0; start < work.length; start += FILES_PER_BATCH) {
      const batch = work.slice(start, start + FILES_PER_BATCH);
      // Binaries are uploaded one batch at a time, so a failed commit leaves
      // at most one batch of unreferenced uploads behind.
      const prepared = await Promise.all(
        batch.flatMap((job) =>
          job.type === "write" ? [prepare(job.disk)] : [],
        ),
      );
      const result = await this.convex.mutation(api.localImport.syncFromDisk, {
        projectId: this.projectId,
        entries: prepared.map((item) => item.entry),
        deletes: batch.flatMap((job) =>
          job.type === "delete" ? [job.path] : [],
        ),
        ...(expected && {
          expected: batch.map((job) => {
            const path = job.type === "delete" ? job.path : job.disk.path;
            return { path, key: expected.get(path)?.key ?? null };
          }),
        }),
      });
      const skipped = new Set(result?.skipped);
      for (const { entry, key, disk } of prepared) {
        if (skipped.has(entry.path)) continue;
        expect(entry.path, key);
        snapshot[entry.path] = {
          flint: key,
          mtime: disk.mtime,
          size: disk.size,
        };
      }
      for (const job of batch) {
        if (job.type !== "delete" || skipped.has(job.path)) continue;
        expect(job.path, MISSING);
        delete snapshot[job.path];
      }
    }
  }

  private async save() {
    if (!this.record) return;
    await saveSyncRecord(this.projectId, this.record);
  }

  /* ───────────────────────────── view ───────────────────────────── */

  private publish() {
    const view = this.view();
    useFolderSyncStore.setState((state) => ({
      views: { ...state.views, [this.projectId]: view },
    }));
  }

  private status(pending: number, conflictCount: number): FolderSyncStatus {
    if (!isFolderSyncSupported()) return "unsupported";
    if (!this.record?.enabled) return "off";
    if (this.permission !== "granted") return "needs-permission";
    if (conflictCount > 0) return "conflict";
    if (this.error) return "error";
    if (this.running > 0) return "syncing";
    return pending > 0 ? "pending" : "synced";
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
    const status = this.status(pending, conflicts.length);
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
