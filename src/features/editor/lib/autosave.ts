import { ConvexError } from "convex/values";

import type { Id } from "../../../../convex/_generated/dataModel";
import { useEditorStore, type SaveState } from "../store/use-editor-store";
import { tidyBeforeSave } from "./tidy-on-save";

const AUTOSAVE_DELAY_MS = 800;
const RETRY_BASE_MS = 2_000;
const RETRY_MAX_MS = 30_000;

type FileId = Id<"files">;
export type SaveFile = (args: {
  id: FileId;
  content: string;
  /** The text the edit was made to; the server merges what came after it. */
  base?: string;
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
    base: string | undefined;
    failures: number;
    timer: ReturnType<typeof setTimeout>;
    save: SaveFile;
  }
>();

/** Content being written right now, until the write settles. */
const inFlight = new Map<FileId, string>();
/** Those writes: a file has one at a time, so they land in order. */
const writes = new Map<FileId, Promise<unknown>>();

/** Hears about each write that went through, with the text that was sent. */
const savedListeners = new Set<(fileId: FileId, content: string) => void>();
export const onFileSaved = (
  listener: (fileId: FileId, content: string) => void,
) => {
  savedListeners.add(listener);
  return () => void savedListeners.delete(listener);
};

/** Hears about each edit, before it is saved, with the file's new text. */
const editedListeners = new Set<(fileId: FileId, content: string) => void>();
export const onFileEdited = (
  listener: (fileId: FileId, content: string) => void,
) => {
  editedListeners.add(listener);
  return () => void editedListeners.delete(listener);
};

const setSaveState = (fileId: FileId, state: SaveState) =>
  useEditorStore.getState().setSaveState(fileId, state);

const queueSave = (
  fileId: FileId,
  content: string,
  base: string | undefined,
  save: SaveFile,
  failures: number,
  delay: number,
) => {
  pending.set(fileId, {
    content,
    base,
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
 * `ConvexError`s (e.g. the file was deleted) are not retried. Waits for a
 * write already on its way, then writes what was typed since.
 */
export const flushSave = async (
  fileId: FileId,
  save: SaveFile,
): Promise<void> => {
  const writing = writes.get(fileId);
  if (writing) {
    await writing.catch(() => undefined);
    return flushSave(fileId, save);
  }
  const queued = pending.get(fileId);
  if (!queued) return;
  // Its open editor may still trim the text, which queues it again.
  tidyBeforeSave(fileId, queued.content);
  const entry = pending.get(fileId) ?? queued;
  clearTimeout(entry.timer);
  pending.delete(fileId);
  // The edit goes where it was made, not where the caller would save.
  save = entry.save;

  setSaveState(fileId, "saving");
  inFlight.set(fileId, entry.content);
  try {
    const write = save({
      id: fileId,
      content: entry.content,
      base: entry.base,
    });
    writes.set(fileId, write);
    await write;
    writes.delete(fileId);
    // What was typed meanwhile was typed onto the text that is saved now.
    const next = pending.get(fileId);
    if (next && next.base !== undefined) next.base = entry.content;
    else if (!next) setSaveState(fileId, "saved");
    inFlight.delete(fileId);
    for (const listener of savedListeners) listener(fileId, entry.content);
  } catch (error) {
    if (!pending.has(fileId)) {
      if (!(error instanceof ConvexError)) {
        const failures = entry.failures + 1;
        const delay = Math.min(
          RETRY_BASE_MS * 2 ** (failures - 1),
          RETRY_MAX_MS,
        );
        queueSave(fileId, entry.content, entry.base, save, failures, delay);
      }
      setSaveState(fileId, "error");
    }
    throw error;
  } finally {
    writes.delete(fileId);
    inFlight.delete(fileId);
  }
};

/**
 * Debounces a write of `content`; the newest content always wins. `base` is
 * the server's text the content came from.
 */
export const scheduleSave = (
  fileId: FileId,
  content: string,
  save: SaveFile,
  base?: string,
) => {
  const existing = pending.get(fileId);
  if (existing) clearTimeout(existing.timer);
  queueSave(fileId, content, base, save, 0, AUTOSAVE_DELAY_MS);
  setSaveState(fileId, "dirty");
  editedListeners.forEach((listener) => listener(fileId, content));
};

/** The newest unsaved content of a file (queued or being written), if any. */
export const getPendingContent = (fileId: FileId) =>
  pending.get(fileId)?.content ?? inFlight.get(fileId);

/** Unsaved edits that wait to be written, and the text they were made to. */
export const getQueuedSave = (fileId: FileId) => pending.get(fileId);

/** A write of the file is on its way: the server's text is about to change. */
export const isBeingSaved = (fileId: FileId) => inFlight.has(fileId);

export const flushAllSaves = (save: SaveFile) =>
  Promise.all(
    [...new Set([...pending.keys(), ...writes.keys()])].map((fileId) =>
      flushSave(fileId, save),
    ),
  );

/** Edits not yet persisted: queued, awaiting a retry after an error, or in flight. */
export const hasPendingSaves = () => pending.size > 0 || inFlight.size > 0;
