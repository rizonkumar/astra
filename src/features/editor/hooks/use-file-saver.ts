import { useMemo } from "react";

import { useUpdateFile } from "@/features/projects/hooks/use-files";

import type { Id } from "../../../../convex/_generated/dataModel";
import { flushAllSaves, flushSave, scheduleSave } from "../lib/autosave";

/** Debounced autosave bound to the Convex `updateFile` mutation. */
export const useFileSaver = () => {
  const updateFile = useUpdateFile();
  return useMemo(
    () => ({
      schedule: (fileId: Id<"files">, content: string) =>
        scheduleSave(fileId, content, updateFile),
      flush: (fileId: Id<"files">) => flushSave(fileId, updateFile),
      flushAll: () => flushAllSaves(updateFile),
    }),
    [updateFile],
  );
};
