/**
 * Folder sync state kept in this browser's IndexedDB, keyed by project id:
 * the folder handle (IndexedDB can store `FileSystemDirectoryHandle`s, plain
 * storage can't), whether sync is on, and the snapshot of what both sides
 * looked like at the last sync.
 */

/** One path at its last sync: the Flint content key and the disk file's stat. */
export interface SnapshotEntry {
  flint: string;
  mtime: number;
  size: number;
}

export type Snapshot = Record<string, SnapshotEntry>;

export interface SyncRecord {
  handle: FileSystemDirectoryHandle;
  enabled: boolean;
  snapshot: Snapshot;
  lastSyncedAt?: number;
}

const DB_NAME = "flint-folder-sync";
const STORE = "projects";

let dbPromise: Promise<IDBDatabase> | null = null;

const openDb = () => {
  dbPromise ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error);
    };
  });
  return dbPromise;
};

const run = async <T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
) => {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    const request = action(db.transaction(STORE, mode).objectStore(STORE));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
};

export const loadSyncRecord = async (projectId: string) =>
  ((await run("readonly", (store) => store.get(projectId))) as
    SyncRecord | undefined) ?? null;

export const saveSyncRecord = (projectId: string, record: SyncRecord) =>
  run("readwrite", (store) => store.put(record, projectId));

export const deleteSyncRecord = (projectId: string) =>
  run("readwrite", (store) => store.delete(projectId));
