import { toast } from "sonner";

import { errorText } from "@/lib/error-text";

/** Long enough to read what happened and still take it back. */
export const UNDO_MS = 10_000;

/** Runs an undo from a message; if it fails, a message says so. */
export const undoOrSay = async (undo: () => unknown) => {
  try {
    await undo();
  } catch (error) {
    toast.error("Couldn't undo that", {
      description: errorText(error, "Check your connection."),
    });
  }
};

/**
 * Says that something is done, with an Undo. For everything that has a way
 * back: it happens at once instead of asking first (`ConfirmDialog`).
 */
export const toastUndo = (
  message: string,
  undo: () => unknown,
  { id, description }: { id?: string; description?: string } = {},
) =>
  toast(message, {
    id,
    description,
    duration: UNDO_MS,
    action: {
      label: "Undo",
      onClick: () => void undoOrSay(undo),
    },
  });
