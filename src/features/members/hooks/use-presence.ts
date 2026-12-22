import { useMutation, useQuery } from "convex/react";
import { useEffect } from "react";

import {
  getTabState,
  useEditorStore,
} from "@/features/editor/store/use-editor-store";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { PRESENCE_EVERY_MS } from "../../../../convex/lib/memberLimits";

/** Lets a run of quick tab switches settle before telling the others. */
const SETTLE_MS = 400;

const useIsShared = (projectId: Id<"projects"> | null) =>
  Boolean(
    useQuery(api.members.list, projectId ? { projectId } : "skip")?.members
      .length,
  );

/**
 * Tells the others that this tab has the project open, and which file, while
 * it is in front. Does nothing in a project with one person.
 */
export const usePresence = (projectId: Id<"projects">, inEditor: boolean) => {
  const shared = useIsShared(projectId);
  const here = useMutation(api.members.here);
  const gone = useMutation(api.members.gone);
  const fileId = useEditorStore((store) =>
    inEditor ? getTabState(store.tabs, projectId).activeTabId : null,
  );

  useEffect(() => {
    if (!shared) return;
    const tell = () => {
      if (document.visibilityState !== "visible") return;
      // Missing one is fine: the next one is seconds away.
      void here({ projectId, fileId: fileId ?? undefined }).catch(() => null);
    };
    const settle = window.setTimeout(tell, SETTLE_MS);
    const timer = window.setInterval(tell, PRESENCE_EVERY_MS);
    document.addEventListener("visibilitychange", tell);
    return () => {
      window.clearTimeout(settle);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tell);
    };
  }, [shared, here, projectId, fileId]);

  useEffect(() => {
    if (!shared) return;
    return () => void gone({ projectId }).catch(() => null);
  }, [shared, gone, projectId]);
};

/**
 * The others who have the project open now. This tab's own heartbeat makes
 * the server look again, so people who closed theirs drop out by themselves.
 */
export const usePresent = (projectId: Id<"projects"> | null) => {
  const shared = useIsShared(projectId);
  return (
    useQuery(
      api.members.present,
      projectId && shared ? { projectId } : "skip",
    ) ?? []
  );
};
