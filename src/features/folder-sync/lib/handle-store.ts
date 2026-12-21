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
    request.onsuccess = () => {
      const db = request.result;
      // Another tab upgrading the database, or the browser closing it: let go
      // and reopen on the next call instead of failing on a dead connection.
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      db.onclose = () => {
        dbPromise = null;
      };
      resolve(db);
    };
    request.onerror = () => {
      dbPromise = null;
      reject(request.error);
    };
    request.onblocked = () => {
      dbPromise = null;
      reject(new Error("The folder sync database is blocked by another tab"));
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
    const transaction = db.transaction(STORE, mode);
    const request = action(transaction.objectStore(STORE));
    // A write is durable once its transaction completes, not when the
    // request succeeds; reads are done as soon as the request is.
    if (mode === "readwrite") {
      transaction.oncomplete = () => resolve(request.result);
    } else {
      request.onsuccess = () => resolve(request.result);
    }
    request.onerror = () => reject(request.error);
    transaction.onabort = () =>
      reject(transaction.error ?? new Error("Transaction aborted"));
  });
};

export const loadSyncRecord = async (projectId: string) =>
  ((await run("readonly", (store) => store.get(projectId))) as
    SyncRecord | undefined) ?? null;

export const saveSyncRecord = (projectId: string, record: SyncRecord) =>
  run("readwrite", (store) => store.put(record, projectId));

export const deleteSyncRecord = (projectId: string) =>
  run("readwrite", (store) => store.delete(projectId));
