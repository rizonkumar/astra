import { useMutation } from "convex/react";
import { useMemo } from "react";

import { useUpdateFile } from "@/features/projects/hooks/use-files";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  flushAllSaves,
  flushSave,
  scheduleSave,
  type SaveFile,
} from "../lib/autosave";

/**
 * Debounced autosave bound to the Convex `updateFile` mutation, or, while
 * the editor views a thread branch, to that branch.
 */
export const useFileSaver = (branchId?: Id<"branches"> | null) => {
  const updateFile = useUpdateFile();
  const saveOnBranch = useMutation(api.branches.saveFile);
  return useMemo(() => {
    const save: SaveFile = branchId
      ? ({ id, content, base }) =>
          saveOnBranch({ branchId, fileId: id, content, base })
      : updateFile;
    return {
      schedule: (fileId: Id<"files">, content: string, base?: string) =>
        scheduleSave(fileId, content, save, base),
      flush: (fileId: Id<"files">) => flushSave(fileId, save),
      flushAll: () => flushAllSaves(save),
    };
  }, [branchId, updateFile, saveOnBranch]);
};
