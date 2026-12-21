import { usePaginatedQuery } from "convex/react";
import { useEffect, useMemo } from "react";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { buildProjectPaths, type ProjectFilePath } from "../lib/project-paths";

export type { ProjectFilePath };

const PAGE_SIZE = 1_000;

/**
 * Every file in the project with its path, built from metadata-only pages
 * (never file contents). Loads all pages while `enabled`.
 */
export const useProjectPaths = (projectId: Id<"projects">, enabled = true) => {
  const { results, status, loadMore } = usePaginatedQuery(
    api.search.listEntries,
    enabled ? { projectId } : "skip",
    { initialNumItems: PAGE_SIZE },
  );

  useEffect(() => {
    if (status === "CanLoadMore") loadMore(PAGE_SIZE);
  }, [status, loadMore]);

  const files = useMemo(() => buildProjectPaths(results), [results]);

  return { files, isLoading: status === "LoadingFirstPage" };
};
