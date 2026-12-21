import { ConvexError } from "convex/values";

import type { Id } from "../../../../convex/_generated/dataModel";
import { useEditorStore, type SaveState } from "../store/use-editor-store";

const AUTOSAVE_DELAY_MS = 800;
const RETRY_BASE_MS = 2_000;
const RETRY_MAX_MS = 30_000;

type FileId = Id<"files">;
export type SaveFile = (args: {
  id: FileId;
  content: string;
}) => Promise<unknown>;

/**
 * Unsaved content per file; `failures` counts failed attempts for backoff.
 * `save` is where the edit was made (main, or the branch the editor viewed),
 * so a later flush writes it there whoever triggers it.
 */
const pending = new Map<
  FileId,
  {
    content: string;
    failures: number;
    timer: ReturnType<typeof setTimeout>;
    save: SaveFile;
  }
>();

/** Content being written right now, until the write settles. */
const inFlight = new Map<FileId, string>();

const setSaveState = (fileId: FileId, state: SaveState) =>
  useEditorStore.getState().setSaveState(fileId, state);

const queueSave = (
  fileId: FileId,
  content: string,
  save: SaveFile,
  failures: number,
  delay: number,
) => {
  pending.set(fileId, {
    content,
    failures,
    save,
    timer: setTimeout(
      // A failed write is already shown as the file's "error" save state and
      // retried by `flushSave`; there is nobody else to tell here.
      () => void flushSave(fileId, save).catch(() => undefined),
      delay,
    ),
  });
};

/**
 * Writes a file now if it has unsaved edits. On a transient failure the
 * content is kept (unless newer edits replaced it) and retried with backoff;
 * `ConvexError`s (e.g. the file was deleted) are not retried.
 */
export const flushSave = async (fileId: FileId, save: SaveFile) => {
  const entry = pending.get(fileId);
  if (!entry) return;
  clearTimeout(entry.timer);
  pending.delete(fileId);
  // The edit goes where it was made, not where the caller would save.
  save = entry.save;

  setSaveState(fileId, "saving");
  inFlight.set(fileId, entry.content);
  try {
    await save({ id: fileId, content: entry.content });
    if (!pending.has(fileId)) setSaveState(fileId, "saved");
  } catch (error) {
    if (!pending.has(fileId)) {
      if (!(error instanceof ConvexError)) {
        const failures = entry.failures + 1;
        const delay = Math.min(
          RETRY_BASE_MS * 2 ** (failures - 1),
          RETRY_MAX_MS,
        );
        queueSave(fileId, entry.content, save, failures, delay);
      }
      setSaveState(fileId, "error");
    }
    throw error;
  } finally {
    if (inFlight.get(fileId) === entry.content) inFlight.delete(fileId);
  }
};

/** Debounces a write of `content`; the newest content always wins. */
export const scheduleSave = (
  fileId: FileId,
  content: string,
  save: SaveFile,
) => {
  const existing = pending.get(fileId);
  if (existing) clearTimeout(existing.timer);
  queueSave(fileId, content, save, 0, AUTOSAVE_DELAY_MS);
  setSaveState(fileId, "dirty");
};

/** The newest unsaved content of a file (queued or being written), if any. */
export const getPendingContent = (fileId: FileId) =>
  pending.get(fileId)?.content ?? inFlight.get(fileId);

export const flushAllSaves = (save: SaveFile) =>
  Promise.all([...pending.keys()].map((fileId) => flushSave(fileId, save)));

/** Edits not yet persisted: queued, awaiting a retry after an error, or in flight. */
export const hasPendingSaves = () => pending.size > 0 || inFlight.size > 0;
