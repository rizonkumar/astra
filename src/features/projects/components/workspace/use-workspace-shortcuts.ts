import { useEffect } from "react";
import { flushSync } from "react-dom";

import { onAskAgent } from "@/features/editor/lib/agent-bridge";

import { useWorkspaceStore } from "./use-workspace-store";

/** Reveals the agent panel synchronously so the composer can take focus. */
export const revealAgent = (isDesktop: boolean) =>
  flushSync(() => {
    const store = useWorkspaceStore.getState();
    if (isDesktop) store.setShowAgent(true);
    else store.setMobilePane("agent");
  });

/**
 * "Ask agent" from the editor reveals the agent panel. Keyboard shortcuts live
 * in the workbench action registry (`src/features/workbench/actions.ts`).
 */
export const useAskAgentReveal = (isDesktop: boolean, enabled = true) => {
  useEffect(
    () => (enabled ? onAskAgent(() => revealAgent(isDesktop)) : undefined),
    [isDesktop, enabled],
  );
};
