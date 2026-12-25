import { useEffect } from "react";

import { useMediaQuery } from "@/hooks/use-media-query";

import { useWorkspaceStore } from "./use-workspace-store";

/** Narrower than this, the sidebar and the agent leave the editor no room. */
const CRAMPED = "(max-width: 1023px)";

/**
 * In a cramped window only one side panel stands beside the editor: opening
 * one closes the other. What this closed opens again once there is room.
 *
 * True while both are still open there, until the sidebar has made way: draw
 * only the agent, or the squeezed widths would be saved as the user's own.
 */
export const useOneSidePanel = (hasAgent: boolean) => {
  const cramped = useMediaQuery(CRAMPED);
  const both = useWorkspaceStore((store) => store.showFiles && store.showAgent);

  useEffect(() => {
    if (!cramped || !hasAgent) return;
    let closed: "files" | "agent" | null = null;
    const close = (panel: "files" | "agent") => {
      closed = panel;
      const { setShowFiles, setShowAgent } = useWorkspaceStore.getState();
      if (panel === "files") setShowFiles(false);
      else setShowAgent(false);
    };

    const start = useWorkspaceStore.getState();
    if (start.showFiles && start.showAgent) close("files");
    const unsubscribe = useWorkspaceStore.subscribe((now, before) => {
      if (!now.showFiles || !now.showAgent) return;
      // The one that was there makes way for the one just opened.
      close(before.showFiles ? "files" : "agent");
    });
    return () => {
      unsubscribe();
      const { setShowFiles, setShowAgent } = useWorkspaceStore.getState();
      if (closed === "files") setShowFiles(true);
      if (closed === "agent") setShowAgent(true);
    };
  }, [cramped, hasAgent]);

  return cramped && hasAgent && both;
};
