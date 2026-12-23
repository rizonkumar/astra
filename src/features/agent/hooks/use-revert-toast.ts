import { useMutation } from "convex/react";
import { toast } from "sonner";

import { errorText } from "@/lib/error-text";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

/** Long enough to read what happened and still take it back. */
const UNDO_MS = 10_000;

interface Reverted {
  /** Why something was left as it is. */
  message?: string | null;
  /** Takes the revert back; null when it changed nothing. */
  undoId: Id<"reverts"> | null;
}

/** Says what a revert did, with an Undo that puts it all back. */
export const useRevertToast = () => {
  const undoRevert = useMutation(api.checkpoints.undoRevert);
  return ({ message, undoId }: Reverted, done: string) => {
    const options = undoId
      ? {
          duration: UNDO_MS,
          action: {
            label: "Undo",
            onClick: () =>
              void undoRevert({ revertId: undoId })
                .then(() => toast.success("Revert undone"))
                .catch((error: unknown) => toast.error(errorText(error))),
          },
        }
      : undefined;
    if (message) toast.info(message, options);
    else if (undoId) toast(done, options);
  };
};
