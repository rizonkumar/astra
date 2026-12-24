import { usePaginatedQuery } from "convex/react";
import { useEffect, useMemo } from "react";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { buildProjectPaths, type ProjectFilePath } from "../lib/project-paths";

export type { ProjectFilePath };

const PAGE_SIZE = 1_000;

/** Every file and folder, from metadata-only pages (never file contents). */
const useEntries = (projectId: Id<"projects">, enabled: boolean) => {
  const { results, status, loadMore } = usePaginatedQuery(
    api.search.listEntries,
    enabled ? { projectId } : "skip",
    { initialNumItems: PAGE_SIZE },
  );

  useEffect(() => {
    if (status === "CanLoadMore") loadMore(PAGE_SIZE);
  }, [status, loadMore]);

  return {
    results,
    isLoading: status === "LoadingFirstPage",
    isComplete: status === "Exhausted",
  };
};

/** The files and folders loaded so far; the rest follows while `enabled`. */
export const useProjectEntries = (
  projectId: Id<"projects">,
  enabled: boolean,
) => {
  const { results, isComplete } = useEntries(projectId, enabled);
  return { entries: results, isComplete };
};

/** Every file in the project with its path. Loads all pages while `enabled`. */
export const useProjectPaths = (projectId: Id<"projects">, enabled = true) => {
  const { results, isLoading } = useEntries(projectId, enabled);
  const files = useMemo(() => buildProjectPaths(results), [results]);
  return { files, isLoading };
};

/** Every folder in the project with its path. */
export const useProjectFolders = (projectId: Id<"projects">) => {
  const { results, isLoading } = useEntries(projectId, true);
  const folders = useMemo(
    () => buildProjectPaths(results, "folder"),
    [results],
  );
  return { folders, isLoading };
};
