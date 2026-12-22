import { useMutation } from "convex/react";
import { toast } from "sonner";

import { getMutationErrorMessage } from "@/features/projects/components/file-explorer/errors";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

/** Deletes a thread with an Undo; resolves to whether it is gone. */
export const useDeleteThread = () => {
  const remove = useMutation(api.conversations.remove);
  const restore = useMutation(api.trash.restoreThread);
  return async (id: Id<"conversations">) => {
    try {
      await remove({ id });
    } catch (error) {
      toast.error(getMutationErrorMessage(error, "Couldn't delete the thread"));
      return false;
    }
    toast("Thread deleted", {
      action: {
        label: "Undo",
        onClick: () =>
          void restore({ id }).catch(() =>
            toast.error("Couldn't bring the thread back"),
          ),
      },
    });
    return true;
  };
};
