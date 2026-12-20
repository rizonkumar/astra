"use client";

import { useMutation, useQuery } from "convex/react";
import { useCallback } from "react";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { projectHref, type WorkspaceLayout } from "../lib/routes";

/** The layout projects open in (Editor or Agent), saved per user. */
export const usePreferredLayout = () => {
  const settings = useQuery(api.settings.get);
  const update = useMutation(api.settings.update);

  const setPreferredLayout = useCallback(
    (preferredLayout: WorkspaceLayout) => update({ preferredLayout }),
    [update],
  );

  return {
    preferredLayout: (settings?.preferredLayout ?? "editor") as WorkspaceLayout,
    setPreferredLayout,
  };
};

/** Link target for a project in the user's preferred layout. */
export const useProjectHref = () => {
  const { preferredLayout } = usePreferredLayout();
  return useCallback(
    (projectId: Id<"projects">) => projectHref(projectId, preferredLayout),
    [preferredLayout],
  );
};
