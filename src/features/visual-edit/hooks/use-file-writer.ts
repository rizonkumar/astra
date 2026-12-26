"use client";

import { useMutation, useQuery } from "convex/react";
import { useCallback, useEffect, useMemo, useRef } from "react";

import {
  branchFileKey,
  useEditorBranchStore,
} from "@/features/branches/store/use-editor-branch";
import type { SaveFile } from "@/features/editor/lib/autosave";
import { getViewOfFile } from "@/features/editor/lib/editor-bridge";
import { useBranchLayer } from "@/features/preview/hooks/use-branch-layer";
import { layBranchOverMain } from "@/features/preview/lib/branch-workspace";
import { snapshotFiles } from "@/features/preview/lib/file-tree";
import { useUpdateFile } from "@/features/projects/hooks/use-files";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import type { FileChange } from "../lib/plan";
import { writeChange } from "../lib/save";
import { CannotEdit } from "../lib/types";

/**
 * The text files of main, or of a branch, by path, and a way to change one the
 * way typing in the editor would.
 */
export const useFileWriter = ({
  projectId,
  branchId,
  enabled,
}: {
  projectId: Id<"projects">;
  branchId: Id<"branches"> | null;
  /** Reads the files while true. */
  enabled: boolean;
}) => {
  const records = useQuery(
    api.files.getFiles,
    enabled ? { projectId } : "skip",
  );
  const layer = useBranchLayer(enabled ? branchId : null);
  const updateFile = useUpdateFile();
  const saveOnBranch = useMutation(api.branches.saveFile);
  const savePath = useMutation(api.branches.savePath);

  /** Null until they are loaded. */
  const project = useMemo(() => {
    if (!enabled || !records || (branchId && !layer)) return null;
    const main = snapshotFiles(records);
    const ids = new Map<string, Id<"files">>();
    for (const [id, { path, type }] of main) {
      if (type === "file") ids.set(path, id);
    }
    const { files } = layBranchOverMain(main.values(), layer ?? []);
    return { files, ids };
  }, [enabled, records, branchId, layer]);
  const latest = useRef(project);
  useEffect(() => {
    latest.current = project;
  }, [project]);

  const write = useCallback(
    async (change: FileChange) => {
      const { path } = change;
      const id = latest.current?.ids.get(path);
      if (!id && !branchId) throw new CannotEdit(`${path} was deleted.`);
      const key = id ?? branchFileKey(branchId!, path);
      const save: SaveFile = !branchId
        ? updateFile
        : id
          ? ({ content, base }) =>
              saveOnBranch({ branchId, fileId: id, content, base })
          : ({ content, base }) => savePath({ branchId, path, content, base });
      const viewed =
        useEditorBranchStore.getState().byProject[projectId] ?? null;
      const sameVersion = !id || viewed === branchId;
      await writeChange(change, {
        key,
        save,
        sameVersion,
        view: sameVersion ? getViewOfFile(key) : null,
        saved: () => latest.current?.files.get(path) ?? null,
      });
    },
    [projectId, branchId, updateFile, saveOnBranch, savePath],
  );

  /** The files as last rendered, for work that outlives a render. */
  const current = useCallback(() => latest.current, []);
  return { project, current, write };
};
