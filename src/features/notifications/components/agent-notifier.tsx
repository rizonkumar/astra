"use client";

import { useQuery } from "convex/react";
import { useEffect, useRef } from "react";

import { useOpenThread } from "@/features/conversations/hooks/use-open-thread";

import { api } from "../../../../convex/_generated/api";
import { threadTag } from "../../../../convex/lib/notices";
import { usePushSubscription } from "../hooks/use-push-subscription";
import {
  newlyNeedingAttention,
  NOTICE,
  statusesOf,
  titleWithCount,
  type ThreadStatus,
} from "../lib/attention";
import {
  closeThreadNotifications,
  isFlintFocused,
  notificationPermission,
  showNotification,
  trackFocus,
} from "../lib/browser-notification";
import { clickedThread } from "../lib/clicked-thread";
import { useNotificationPreference } from "../store/use-notification-preference";

/**
 * Tells the user when a run finishes, fails or asks something while they are
 * elsewhere: a count in the tab's title while the tab is hidden and, once
 * turned on in Settings → Agent, a notification that opens the thread while
 * no Flint tab has focus. While Flint is closed, push does it (see
 * `convex/push.ts`). Renders nothing.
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
  usePushSubscription();

  // A notification shown by the service worker was clicked.
  useEffect(() => {
    const worker = navigator.serviceWorker;
    if (!worker) return;
    const onMessage = (event: MessageEvent) => {
      const thread = clickedThread(event.data);
      if (thread) openRef.current(thread);
    };
    worker.addEventListener("message", onMessage);
    worker.startMessages();
    return () => worker.removeEventListener("message", onMessage);
  }, []);

  useEffect(() => {
    const reset = () => {
      if (document.visibilityState === "hidden") return;
      void closeThreadNotifications().catch(() => undefined);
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
        void showNotification(thread.title, {
          body: NOTICE[thread.status] ?? "",
          tag: threadTag(thread._id),
          thread: { _id: thread._id, projectId: thread.projectId },
          onClick: () => openRef.current(thread),
        });
      }
    })();
  }, [threads]);

  return null;
};
