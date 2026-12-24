import { useMutation } from "convex/react";
import { useCallback } from "react";
import { toast } from "sonner";

import { toastUndo, UNDO_MS } from "@/lib/undo-toast";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

interface Reverted {
  /** Why something was left as it is. */
  message?: string | null;
  /** Takes the revert back; null when it changed nothing. */
  undoId: Id<"reverts"> | null;
  /** The revert was too large to keep a way back. */
  tooLarge?: boolean;
}

/** Says what a revert did, with an Undo that puts it all back. */
export const useRevertToast = () => {
  const undoRevert = useMutation(api.checkpoints.undoRevert);
  return useCallback(
    ({ message, undoId, tooLarge }: Reverted, done: string) => {
      const description = tooLarge
        ? "This revert was too large to undo."
        : undefined;
      if (undoId) {
        toastUndo(message ?? done, () => undoRevert({ revertId: undoId }), {
          description,
        });
      } else if (message || tooLarge) {
        toast(message ?? done, { description, duration: UNDO_MS });
      }
    },
    [undoRevert],
  );
};
