import { useMutation } from "convex/react";
import { toast } from "sonner";

import { getMutationErrorMessage } from "@/features/projects/components/file-explorer/errors";
import { toastUndo } from "@/lib/undo-toast";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

/** Deletes a thread with an Undo; resolves to whether it is gone. */
export const useDeleteThread = () => {
  const remove = useMutation(api.conversations.remove);
  const restore = useMutation(api.trash.restoreThread);
  return async (id: Id<"conversations">) => {
    let stopped = 0;
    try {
      // An older server doesn't say.
      stopped = (await remove({ id }))?.stopped ?? 0;
    } catch (error) {
      toast.error(
        getMutationErrorMessage(
          error,
          "Couldn't delete the thread. Try again.",
        ),
      );
      return false;
    }
    toastUndo("Thread deleted", () => restore({ id }), {
      description:
        stopped > 0
          ? "The agent was still working in it and has stopped."
          : undefined,
    });
    return true;
  };
};
