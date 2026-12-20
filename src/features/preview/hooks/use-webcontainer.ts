import { useEffect, useState, useSyncExternalStore } from "react";

import type { Doc } from "../../../../convex/_generated/dataModel";
import { PreviewRuntime, type PreviewSettings } from "../lib/preview-runtime";

interface UseWebContainerOptions {
  files: Doc<"files">[] | undefined;
  settings: PreviewSettings | undefined;
  /** Boots the container once true; files keep syncing while it stays true. */
  enabled: boolean;
}

export const useWebContainer = ({
  files,
  settings,
  enabled,
}: UseWebContainerOptions) => {
  const [runtime] = useState(() => new PreviewRuntime());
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

  useEffect(() => runtime.reset, [runtime]);

  return {
    ...state,
    restart: runtime.restart,
    dismissIssue: runtime.dismissIssue,
    runtime,
  };
};
