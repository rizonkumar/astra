/** What the queued-messages list knows about waiting and editing. Pure. */

/** The message being edited, and what has been typed over it. */
export interface QueueEdit {
  id: string;
  original: string;
  value: string;
  saving: boolean;
}

/**
 * Which messages can't go because one above them holds them back, mirroring
 * the server's `nextInQueue`: a failed one, or one being edited. `queue` is
 * one person's, oldest first.
 */
export const heldBack = (
  queue: readonly { _id: string; failed: boolean }[],
  editingId: string | null,
): Map<string, "failed" | "edit"> => {
  const waiting = new Map<string, "failed" | "edit">();
  let behind: "failed" | "edit" | null = null;
  for (const item of queue) {
    if (behind && !item.failed) waiting.set(item._id, behind);
    if (item.failed) behind = "failed";
    else if (item._id === editingId) behind ??= "edit";
  }
  return waiting;
};

/** The edited message was sent or removed; a save under way answers itself. */
export const leftQueue = (edit: QueueEdit, queue: readonly { _id: string }[]) =>
  !edit.saving && !queue.some((item) => item._id === edit.id);

/** What would be lost with the message gone, or null if nothing changed. */
export const unsavedText = ({ original, value }: QueueEdit) => {
  const text = value.trim();
  return text && text !== original.trim() ? text : null;
};
