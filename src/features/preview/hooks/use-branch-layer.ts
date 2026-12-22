import { useEffect, useMemo } from "react";
import { usePaginatedQuery } from "convex/react";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import type { BranchLayerRow } from "../lib/branch-workspace";

const PAGE = 100;

/** Every changed path of an open branch, kept current; undefined while loading. */
export const useBranchLayer = (
  branchId: Id<"branches"> | null,
): BranchLayerRow[] | undefined => {
  const { results, status, loadMore } = usePaginatedQuery(
    api.branches.layer,
    branchId ? { branchId, live: true } : "skip",
    { initialNumItems: PAGE },
  );
  useEffect(() => {
    if (status === "CanLoadMore") loadMore(PAGE);
  }, [status, loadMore]);
  return useMemo(
    () => (status === "Exhausted" ? results : undefined),
    [status, results],
  );
};
