"use client";

import { useEffect, useMemo } from "react";

import {
  branchFileKey,
  useEditorBranch,
} from "@/features/branches/store/use-editor-branch";
import { useBranchLayer } from "@/features/preview/hooks/use-branch-layer";
import { useProjectEntries } from "@/features/workbench/hooks/use-project-paths";
import { buildProjectPaths } from "@/features/workbench/lib/project-paths";

import type { Id } from "../../../../convex/_generated/dataModel";
import { pruneBookmarks } from "../lib/bookmarks";
import {
  BOOKMARKS_KEY,
  getBookmarks,
  useBookmarksStore,
} from "../store/use-bookmarks";

/** Knows the marked files' paths and drops the marks of deleted ones. */
const Paths = ({
  projectId,
  branchId,
}: {
  projectId: Id<"projects">;
  branchId: Id<"branches"> | null;
}) => {
  const { entries, isComplete } = useProjectEntries(projectId, true);
  const layer = useBranchLayer(branchId);
  const files = useBookmarksStore((store) =>
    getBookmarks(store, projectId, branchId),
  );

  /** Null while anything is still loading. */
  const paths = useMemo(() => {
    if (!isComplete || (branchId && !layer)) return null;
    const idByPath = new Map(
      buildProjectPaths(entries).map(({ id, path }) => [path, id as string]),
    );
    if (branchId && layer) {
      for (const { path, kind } of layer) {
        if (kind !== "file") idByPath.delete(path);
        else if (!idByPath.has(path)) {
          idByPath.set(path, branchFileKey(branchId, path));
        }
      }
    }
    return new Map([...idByPath].map(([path, id]) => [id, path]));
  }, [entries, isComplete, branchId, layer]);

  useEffect(() => {
    if (!paths) return;
    const { setPaths, setFiles } = useBookmarksStore.getState();
    setPaths(paths);
    const kept = pruneBookmarks(files, (fileId) => paths.has(fileId));
    if (kept !== files) setFiles(projectId, branchId, kept);
  }, [paths, files, projectId, branchId]);

  useEffect(
    () => () => useBookmarksStore.getState().setPaths(new Map()),
    [projectId, branchId],
  );
  return null;
};

/** Mounted with the IDE; asks for nothing until a line is marked. */
export const BookmarksKeeper = ({
  projectId,
}: {
  projectId: Id<"projects">;
}) => {
  const branchId = useEditorBranch(projectId);
  const hasMarks = useBookmarksStore(
    (store) => Object.keys(getBookmarks(store, projectId, branchId)).length > 0,
  );

  // Marks made in another tab, which this one would otherwise write over.
  useEffect(() => {
    const onStorage = ({ key }: StorageEvent) => {
      if (key === BOOKMARKS_KEY) void useBookmarksStore.persist.rehydrate();
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  return hasMarks ? (
    <Paths
      key={`${projectId}:${branchId ?? "main"}`}
      projectId={projectId}
      branchId={branchId}
    />
  ) : null;
};
