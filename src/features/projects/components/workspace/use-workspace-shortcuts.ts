import { useEffect } from "react";
import { flushSync } from "react-dom";

import {
  onAskAgent,
  requestAgentFocus,
} from "@/features/editor/lib/agent-bridge";

import { useWorkspaceStore } from "./use-workspace-store";

const isMod = (event: KeyboardEvent) => event.metaKey || event.ctrlKey;

/** Reveals the agent panel synchronously so the composer can take focus. */
const revealAgent = (isDesktop: boolean) =>
  flushSync(() => {
    const store = useWorkspaceStore.getState();
    if (isDesktop) store.setShowAgent(true);
    else store.setMobilePane("agent");
  });

/**
 * ⌘B toggles the file tree, ⌘⌥B toggles the agent panel, and ⌘L / "Ask agent"
 * reveal the agent panel (the composer itself handles focusing on ⌘L).
 */
export const useWorkspaceShortcuts = (isDesktop: boolean) => {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isMod(event) || event.shiftKey) return;
      const store = useWorkspaceStore.getState();

      if (event.code === "KeyB") {
        event.preventDefault();
        if (event.altKey) {
          if (isDesktop) store.setShowAgent(!store.showAgent);
          else store.setMobilePane(store.mobilePane === "agent" ? "code" : "agent");
        } else if (isDesktop) {
          store.setShowFiles(!store.showFiles);
        } else {
          store.setMobilePane(store.mobilePane === "files" ? "code" : "files");
        }
      }

      if (event.code === "KeyL" && !event.altKey) {
        requestAgentFocus();
        revealAgent(isDesktop);
      }
    };

    window.addEventListener("keydown", onKeyDown, { capture: true });
    const stopAskAgent = onAskAgent(() => revealAgent(isDesktop));
    return () => {
      window.removeEventListener("keydown", onKeyDown, { capture: true });
      stopAskAgent();
    };
  }, [isDesktop]);
};
