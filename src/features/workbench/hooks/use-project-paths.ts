import { usePaginatedQuery } from "convex/react";
import { useEffect, useMemo } from "react";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

const PAGE_SIZE = 1_000;

export interface ProjectFilePath {
  id: Id<"files">;
  name: string;
  /** "src/app/page.tsx" */
  path: string;
  /** Index in `path` where the file name starts. */
  nameStart: number;
}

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

  const files = useMemo(() => {
    const byId = new Map(results.map((entry) => [entry._id, entry]));
    const pathOf = (id: Id<"files">): string => {
      const entry = byId.get(id);
      if (!entry) return "";
      return entry.parentId
        ? `${pathOf(entry.parentId)}/${entry.name}`
        : entry.name;
    };
    return results
      .filter((entry) => entry.type === "file")
      .map((entry): ProjectFilePath => {
        const path = pathOf(entry._id);
        return {
          id: entry._id,
          name: entry.name,
          path,
          nameStart: path.length - entry.name.length,
        };
      })
      .sort((a, b) =>
        a.path.localeCompare(b.path, undefined, { numeric: true }),
      );
  }, [results]);

  return { files, isLoading: status === "LoadingFirstPage" };
};
