import { useEffect, useSyncExternalStore } from "react";

import { useRuntimeConfig } from "@/features/env/hooks/use-runtime-config";

import type { Doc, Id } from "../../../../convex/_generated/dataModel";
import { getSharedRuntime, retainSharedRuntime } from "../lib/shared-runtime";

interface UseWebContainerOptions {
  projectId: Id<"projects">;
  files: Doc<"files">[] | undefined;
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
  enabled,
}: UseWebContainerOptions) => {
  const runtime = getSharedRuntime(projectId);
  const state = useSyncExternalStore(
    runtime.subscribe,
    runtime.getSnapshot,
    runtime.getSnapshot,
  );

  const configured = useRuntimeConfig(runtime, projectId, enabled);

  useEffect(() => {
    if (enabled && files && configured) runtime.start(files);
  }, [runtime, enabled, files, configured]);

  useEffect(() => retainSharedRuntime(projectId), [projectId]);

  return {
    ...state,
    restart: runtime.restart,
    dismissIssue: runtime.dismissIssue,
    runtime,
  };
};
