import { useEffect } from "react";

import {
  getTabState,
  useEditorStore,
} from "@/features/editor/store/use-editor-store";
import { useMediaQuery } from "@/hooks/use-media-query";

import type { Id } from "../../../../../convex/_generated/dataModel";
import { useWorkspaceStore } from "./use-workspace-store";

/** Narrower than this, the sidebar and the agent leave the editor no room. */
export const CRAMPED = "(max-width: 1023px)";

/**
 * In a cramped window only one side panel stands beside the editor: opening
 * one closes the other. What this closed opens again once there is room.
 *
 * True while both are still open there, until the sidebar has made way: draw
 * only the agent, or they would squeeze each other for a moment.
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

/**
 * Splitting the editor in a cramped window takes the side panel's room too:
 * beside it both halves would be too narrow to read. It can be opened again
 * by hand; else it comes back with the split's end, or a wider window.
 */
export const useRoomForSplit = (projectId: Id<"projects">) => {
  const cramped = useMediaQuery(CRAMPED);

  useEffect(() => {
    if (!cramped) return;
    let closed: { showFiles: boolean; showAgent: boolean } | null = null;
    const giveBack = () => {
      const { showFiles, showAgent } = useWorkspaceStore.getState();
      if (closed && !showFiles && !showAgent) {
        useWorkspaceStore.setState(closed);
      }
      closed = null;
    };
    const isSplit = (tabs: Parameters<typeof getTabState>[0]) =>
      getTabState(tabs, projectId).groups.length > 1;

    const unsubscribe = useEditorStore.subscribe((now, before) => {
      const split = isSplit(now.tabs);
      if (split === isSplit(before.tabs)) return;
      if (!split) {
        giveBack();
        return;
      }
      const { showFiles, showAgent } = useWorkspaceStore.getState();
      closed = { showFiles, showAgent };
      useWorkspaceStore.setState({ showFiles: false, showAgent: false });
    });
    return () => {
      unsubscribe();
      giveBack();
    };
  }, [cramped, projectId]);
};
