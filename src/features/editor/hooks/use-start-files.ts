import { useQueries, useQuery } from "convex/react";
import { useEffect, useMemo } from "react";

import { useEditorBranch } from "@/features/branches/store/use-editor-branch";
import { useLatestRun } from "@/features/projects/components/workspace/use-latest-run";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  changedCandidates,
  MAX_RECENT_LOOKUPS,
  recentStartFiles,
  type StartFile,
} from "../lib/start-files";
import { getFileHistory, useEditorStore } from "../store/use-editor-store";

const NONE: ReadonlySet<string> = new Set();

type PathSegments = { _id: Id<"files">; name: string }[];

/** Main's file ids by path; `paths` has one a line, as names can't. */
const useMainFileIds = (projectId: Id<"projects">, paths: string) => {
  const queries = useMemo(
    () =>
      Object.fromEntries(
        (paths ? paths.split("\n") : []).map((path) => [
          path,
          { query: api.branches.mainFileId, args: { projectId, path } },
        ]),
      ),
    [paths, projectId],
  );
  return useQueries(queries) as Record<
    string,
    Id<"files"> | null | Error | undefined
  >;
};

/**
 * What the "No file open" screen offers: files opened lately, and the ones
 * the agent's latest run (or the viewed branch) changed. Both lists hold only
 * files that open, and no file is in both.
 */
export const useStartFiles = (projectId: Id<"projects">) => {
  const history = useEditorStore((store) =>
    getFileHistory(store.recentFiles, projectId),
  );
  const branchId = useEditorBranch(projectId);
  const run = useLatestRun(projectId);
  // The explorer reads the same list while a branch is viewed.
  const branch = useQuery(
    api.branches.changes,
    branchId ? { branchId } : "skip",
  );

  const recentIds = useMemo(
    () => history.slice(0, MAX_RECENT_LOOKUPS),
    [history],
  );
  const pathQueries = useMemo(
    () =>
      Object.fromEntries(
        recentIds.map((id) => [
          id,
          { query: api.files.getFilePath, args: { id } },
        ]),
      ),
    [recentIds],
  );
  const paths = useQueries(pathQueries) as Record<
    string,
    PathSegments | Error | undefined
  >;

  const branchFiles = branch?.files;
  const deletedOnBranch = useMemo(
    () =>
      branchFiles
        ? new Set(
            branchFiles
              .filter((file) => file.kind === "deleted")
              .map((file) => file.path),
          )
        : NONE,
    [branchFiles],
  );
  const sourceLoading = branchId ? branch === undefined : run.loading;
  const { rows: recent, gone } = recentStartFiles(
    recentIds,
    // Which ones the branch deleted isn't known yet: hold their rows.
    branchId && sourceLoading ? {} : paths,
    deletedOnBranch,
  );

  // Deleted while it wasn't open: make room for the one before it.
  const goneKey = gone.join(" ");
  useEffect(() => {
    if (!goneKey) return;
    const { forgetFile } = useEditorStore.getState();
    for (const id of goneKey.split(" ")) {
      forgetFile(projectId, id as Id<"files">);
    }
  }, [goneKey, projectId]);

  const recentLoading = recent.includes(undefined);
  const candidates =
    recentLoading || sourceLoading
      ? []
      : changedCandidates(
          branchId
            ? (branchFiles ?? [])
                .filter((file) => file.kind !== "deleted")
                .map((file) => file.path)
            : run.changedPaths,
          recent,
        );
  const onlyOnBranch = new Set(
    branchFiles
      ?.filter((file) => file.kind === "added")
      .map((file) => file.path),
  );
  const ids = useMainFileIds(
    projectId,
    candidates.filter((path) => !onlyOnBranch.has(path)).join("\n"),
  );

  const changed: StartFile[] = [];
  let idsLoading = false;
  for (const path of candidates) {
    if (onlyOnBranch.has(path)) {
      changed.push({ fileId: null, path });
      continue;
    }
    const fileId = ids[path];
    if (fileId === undefined) idsLoading = true;
    else if (typeof fileId === "string") changed.push({ fileId, path });
  }

  return {
    recent,
    changed,
    onBranch: branchId !== null,
    /** Everything is known: what comes below the recent files can show. */
    ready: !recentLoading && !sourceLoading && !idsLoading,
  };
};
