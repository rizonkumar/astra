import { useEffect } from "react";

import { isBranchFileKey } from "@/features/branches/store/use-editor-branch";
import { useFile } from "@/features/projects/hooks/use-files";

import type { Id } from "../../../../convex/_generated/dataModel";
import {
  forgetPlaces,
  nextPlaceFile,
  usePlaceHistory,
} from "../store/use-place-history";

/** Forgets the place next in one direction once its file is deleted. */
const useLivePlace = (projectId: Id<"projects">, direction: 1 | -1) => {
  const next = usePlaceHistory(({ byProject }) =>
    nextPlaceFile(projectId, byProject[projectId], direction),
  );
  const fileId = next && !isBranchFileKey(next) ? (next as Id<"files">) : null;
  const file = useFile(fileId);
  useEffect(() => {
    if (fileId && file === null) forgetPlaces(projectId, fileId);
  }, [projectId, fileId, file]);
};

/**
 * "Go back" and "Go forward" skip files that were deleted while closed: an
 * open file's tab forgets it, a closed one has no tab to notice.
 */
export const useLivePlaces = (projectId: Id<"projects">) => {
  useLivePlace(projectId, -1);
  useLivePlace(projectId, 1);
};
