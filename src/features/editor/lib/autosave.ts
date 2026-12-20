import type { Id } from "../../../../convex/_generated/dataModel";
import { useEditorStore, type SaveState } from "../store/use-editor-store";

const AUTOSAVE_DELAY_MS = 800;

type FileId = Id<"files">;
export type SaveFile = (args: { id: FileId; content: string }) => Promise<unknown>;

const pending = new Map<
  FileId,
  { content: string; timer: ReturnType<typeof setTimeout> }
>();

const setSaveState = (fileId: FileId, state: SaveState) =>
  useEditorStore.getState().setSaveState(fileId, state);

/** Writes a file now if it has unsaved edits. */
export const flushSave = async (fileId: FileId, save: SaveFile) => {
  const entry = pending.get(fileId);
  if (!entry) return;
  clearTimeout(entry.timer);
  pending.delete(fileId);

  setSaveState(fileId, "saving");
  try {
    await save({ id: fileId, content: entry.content });
    if (!pending.has(fileId)) setSaveState(fileId, "saved");
  } catch (error) {
    setSaveState(fileId, "error");
    throw error;
  }
};

/** Debounces a write of `content`; the newest content always wins. */
export const scheduleSave = (fileId: FileId, content: string, save: SaveFile) => {
  const existing = pending.get(fileId);
  if (existing) clearTimeout(existing.timer);
  pending.set(fileId, {
    content,
    timer: setTimeout(
      () => void flushSave(fileId, save).catch(() => undefined),
      AUTOSAVE_DELAY_MS,
    ),
  });
  setSaveState(fileId, "dirty");
};

export const flushAllSaves = (save: SaveFile) =>
  Promise.all([...pending.keys()].map((fileId) => flushSave(fileId, save)));

export const hasPendingSaves = () => pending.size > 0;
