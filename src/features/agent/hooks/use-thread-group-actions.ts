import { useMutation } from "convex/react";
import { toast } from "sonner";

import { errorText } from "@/lib/error-text";
import { runInParts } from "@/lib/run-in-parts";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

type ThreadId = Id<"conversations">;

export type GroupAction = "pin" | "unpin" | "archive" | "restore" | "delete";

const UNDO_MS = 10_000;

const DONE: Record<GroupAction, string> = {
  pin: "Pinned",
  unpin: "Unpinned",
  archive: "Archived",
  restore: "Restored",
  delete: "Deleted",
};

const threads = (count: number) => `${count} thread${count === 1 ? "" : "s"}`;

/** Pins, archives or deletes several threads, each with one Undo for all. */
export const useThreadGroupActions = () => {
  const setPinned = useMutation(api.conversations.setManyPinned);
  const setArchived = useMutation(api.conversations.setManyArchived);
  const remove = useMutation(api.conversations.removeMany);
  const restore = useMutation(api.trash.restoreThreads);

  /** Resolves to the threads that changed, also when it stopped halfway. */
  return async (action: GroupAction, ids: ThreadId[]) => {
    const changed: ThreadId[] = [];
    const unpinned: ThreadId[] = [];

    const step = async (part: ThreadId[]) => {
      if (action === "delete") return remove({ ids: part });
      if (action === "pin" || action === "unpin") {
        return setPinned({ ids: part, pinned: action === "pin" });
      }
      const result = await setArchived({
        ids: part,
        archived: action === "archive",
      });
      unpinned.push(...result.unpinned);
      return result;
    };
    const failed = await runInParts(ids, async (part) => {
      const result = await step(part);
      changed.push(...result.changed);
      return result;
    });

    const undoStep = (part: ThreadId[]) => {
      if (action === "delete") return restore({ ids: part });
      return action === "pin" || action === "unpin"
        ? setPinned({ ids: part, pinned: action === "unpin" })
        : setArchived({ ids: part, archived: action === "restore" });
    };
    const undo = async () => {
      const problem =
        (await runInParts(changed, undoStep)) ??
        (await runInParts(unpinned, (part) =>
          setPinned({ ids: part, pinned: true }),
        ));
      if (problem) toast.error(`Couldn't undo: ${errorText(problem.error)}`);
    };
    const options = {
      duration: UNDO_MS,
      action: { label: "Undo", onClick: () => void undo() },
    };
    if (failed) {
      toast.error(
        errorText(failed.error),
        changed.length > 0
          ? {
              ...options,
              description: `${DONE[action]} ${changed.length} of ${ids.length}. The others are as they were.`,
            }
          : undefined,
      );
    } else if (changed.length > 0) {
      toast(`${DONE[action]} ${threads(changed.length)}`, options);
    }
    return changed;
  };
};
