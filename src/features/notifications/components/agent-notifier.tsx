"use client";

import { useQuery } from "convex/react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

import { agentHref, editorHref } from "@/features/agent/lib/routes";
import { useThreadRequest } from "@/features/conversations/store/use-thread-request";
import { useWorkspaceStore } from "@/features/projects/components/workspace/use-workspace-store";

import { api } from "../../../../convex/_generated/api";
import {
  newlyNeedingAttention,
  NOTICE,
  statusesOf,
  titleWithCount,
  type ThreadStatus,
  type WatchedThread,
} from "../lib/attention";
import {
  isFlintFocused,
  notificationPermission,
  showNotification,
  trackFocus,
} from "../lib/browser-notification";
import { useNotificationPreference } from "../store/use-notification-preference";

/** Opens a thread in the layout this tab is in. */
const useOpenThread = () => {
  const router = useRouter();
  const pathname = usePathname();
  return (thread: WatchedThread) => {
    const options = { thread: thread._id };
    if (!pathname.startsWith("/projects/")) {
      router.push(agentHref(thread.projectId, options));
      return;
    }
    const workspace = useWorkspaceStore.getState();
    workspace.setZen(false);
    workspace.setShowAgent(true);
    workspace.setMobilePane("agent");
    if (pathname === editorHref(thread.projectId)) {
      useThreadRequest.getState().request(thread);
    } else {
      router.push(editorHref(thread.projectId, options));
    }
  };
};

/**
 * Tells the user when a run finishes, fails or asks something while they are
 * elsewhere: a count in the tab's title while the tab is hidden and, once
 * turned on in Settings → Agent, a browser notification that opens the
 * thread while no Flint tab has focus. Renders nothing.
 */
export const AgentNotifier = () => {
  const threads = useQuery(api.threadBoard.attention);
  const openThread = useOpenThread();
  const openRef = useRef(openThread);
  const before = useRef<Map<string, ThreadStatus> | null>(null);
  /** Threads counted in the title since the tab was hidden. */
  const counted = useRef(new Set<string>());

  useEffect(() => {
    openRef.current = openThread;
  });

  useEffect(trackFocus, []);

  useEffect(() => {
    const reset = () => {
      if (document.visibilityState === "hidden") return;
      counted.current.clear();
      document.title = titleWithCount(document.title, 0);
    };
    document.addEventListener("visibilitychange", reset);
    return () => document.removeEventListener("visibilitychange", reset);
  }, []);

  useEffect(() => {
    if (!threads) return;
    const changed = before.current
      ? newlyNeedingAttention(before.current, threads)
      : [];
    before.current = statusesOf(threads);
    if (changed.length === 0) return;

    if (document.visibilityState === "hidden") {
      for (const thread of changed) counted.current.add(thread._id);
      document.title = titleWithCount(document.title, counted.current.size);
    }

    void (async () => {
      if (notificationPermission() !== "granted") return;
      // Another tab may have changed the setting since this one loaded.
      await useNotificationPreference.persist.rehydrate();
      if (!useNotificationPreference.getState().enabled) return;
      if (await isFlintFocused()) return;
      for (const thread of changed) {
        showNotification(thread.title, {
          body: NOTICE[thread.status] ?? "",
          tag: `flint-${thread._id}`,
          onClick: () => openRef.current(thread),
        });
      }
    })();
  }, [threads]);

  return null;
};
