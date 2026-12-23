"use client";

import { useMutation, useQuery } from "convex/react";
import { useCallback } from "react";

import { useAiFeatures } from "@/features/editor/store/use-editor-preferences";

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

/**
 * Link target for a project in the user's preferred layout; always the Editor
 * while AI features are off (the saved choice is kept for when they return).
 */
export const useProjectHref = () => {
  const { preferredLayout } = usePreferredLayout();
  const layout = useAiFeatures() ? preferredLayout : "editor";
  return useCallback(
    (projectId: Id<"projects">, options?: { thread?: Id<"conversations"> }) =>
      projectHref(projectId, layout, options),
    [layout],
  );
};
