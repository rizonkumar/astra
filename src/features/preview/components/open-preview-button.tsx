"use client";

import { Button } from "@/components/ui/button";
import { useIsDesktop } from "@/features/projects/components/workspace/use-is-desktop";
import { useWorkspaceStore } from "@/features/projects/components/workspace/use-workspace-store";
import { showMainView } from "@/features/workbench/lib/workspace";

/** Whether the preview is on screen, running or still starting. */
export const usePreviewShown = () => {
  const isDesktop = useIsDesktop() ?? true;
  return useWorkspaceStore(
    ({ mainView, mobilePane }) =>
      (isDesktop ? mainView : mobilePane) === "preview",
  );
};

export const OpenPreviewButton = () => {
  const isDesktop = useIsDesktop() ?? true;
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={() => showMainView(isDesktop, "preview")}
    >
      Open the Preview
    </Button>
  );
};
