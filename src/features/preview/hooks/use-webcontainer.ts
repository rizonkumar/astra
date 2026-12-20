import { useEffect, useSyncExternalStore } from "react";

import type { Doc } from "../../../../convex/_generated/dataModel";
import type { PreviewSettings } from "../lib/preview-runtime";
import { getSharedRuntime, retainSharedRuntime } from "../lib/shared-runtime";

interface UseWebContainerOptions {
  projectId: string;
  files: Doc<"files">[] | undefined;
  settings: PreviewSettings | undefined;
  /** Boots the container once true; files keep syncing while it stays true. */
  enabled: boolean;
}

/**
 * The Preview pane's view of the project's shared runtime. A container the
 * agent already booted in the background is reused (and its dev server
 * started) rather than booted again.
 */
export const useWebContainer = ({
  projectId,
  files,
  settings,
  enabled,
}: UseWebContainerOptions) => {
  const runtime = getSharedRuntime(projectId);
  const state = useSyncExternalStore(
    runtime.subscribe,
    runtime.getSnapshot,
    runtime.getSnapshot,
  );

  const installCommand = settings?.installCommand;
  const devCommand = settings?.devCommand;

  useEffect(() => {
    runtime.configure({ installCommand, devCommand });
  }, [runtime, installCommand, devCommand]);

  useEffect(() => {
    if (enabled && files) runtime.start(files);
  }, [runtime, enabled, files]);

  useEffect(() => retainSharedRuntime(projectId), [projectId]);

  return {
    ...state,
    restart: runtime.restart,
    dismissIssue: runtime.dismissIssue,
    runtime,
  };
};
