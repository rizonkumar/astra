import { useMutation } from "convex/react";
import { toast } from "sonner";

import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { useDeleteFile } from "../../hooks/use-files";
import { getMutationErrorMessage } from "./errors";
import { describeEntries, type TreeEntry } from "./selection";

const UNDO_MS = 10_000;

/**
 * Asks for a group action until nothing is left: the server does as much at a
 * time as fits in one transaction. `failed` holds the error that stopped it.
 */
const runInParts = async <T extends string>(
  ids: T[],
  run: (ids: T[]) => Promise<{ rest: T[] }>,
) => {
  try {
    for (let rest = ids; rest.length > 0;) rest = (await run(rest)).rest;
    return null;
  } catch (error) {
    return { error };
  }
};

/** Deletes files and folders, with one Undo that brings all of them back. */
export const useDeleteEntries = (projectId: Id<"projects">) => {
  const deleteFile = useDeleteFile();
  const deleteFiles = useMutation(api.files.deleteFiles);
  const restoreFile = useMutation(api.trash.restoreFile);
  const restoreFiles = useMutation(api.trash.restoreFiles);

  const deleteOne = ({ _id, name }: TreeEntry) =>
    deleteFile({ id: _id }).then(
      (trashId) =>
        void toast(`Deleted ${name}`, {
          duration: UNDO_MS,
          action: {
            label: "Undo",
            onClick: () =>
              void restoreFile({ id: trashId })
                .then((restored) => toast.success(`Restored ${restored.name}`))
                .catch((error: unknown) =>
                  toast.error(
                    getMutationErrorMessage(error, `Couldn't restore ${name}`),
                  ),
                ),
          },
        }),
      (error: unknown) =>
        void toast.error(getMutationErrorMessage(error, "Couldn't delete")),
    );

  const undo = async (trashIds: Id<"fileTrash">[]) => {
    let restored = 0;
    const failed = await runInParts(trashIds, async (ids) => {
      const part = await restoreFiles({ ids });
      restored += part.restored;
      return part;
    });
    if (failed) {
      toast.error(getMutationErrorMessage(failed.error, "Couldn't restore"), {
        description: `${restored} of ${trashIds.length} are back. The others are in Recently deleted.`,
      });
    } else if (restored === 0) toast("Nothing left to restore");
    else toast.success(`Restored ${restored} of ${trashIds.length}`);
  };

  const deleteMany = async (entries: readonly TreeEntry[]) => {
    const trashIds: Id<"fileTrash">[] = [];
    const failed = await runInParts(
      entries.map((entry) => entry._id),
      async (ids) => {
        const part = await deleteFiles({ projectId, ids });
        trashIds.push(...part.trashIds);
        return part;
      },
    );
    const options = {
      duration: UNDO_MS,
      action: { label: "Undo", onClick: () => void undo(trashIds) },
    };
    if (!failed) {
      if (trashIds.length > 0) {
        toast(`Deleted ${describeEntries(entries)}`, options);
      }
      return;
    }
    const message = getMutationErrorMessage(failed.error, "Couldn't delete");
    if (trashIds.length === 0) toast.error(message);
    else {
      toast.error(message, {
        ...options,
        description: `Deleted ${trashIds.length} of ${entries.length}. The others are still there.`,
      });
    }
  };

  return (entries: readonly TreeEntry[]) =>
    entries.length === 1 ? deleteOne(entries[0]) : deleteMany(entries);
};
