"use client";

import { useQuery } from "convex/react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo } from "react";
import { useShallow } from "zustand/react/shallow";

import { agentHref, editorHref } from "@/features/agent/lib/routes";
import {
  syncSeenThreads,
  useSeenThreads,
} from "@/features/agent/lib/thread-state";
import { useOpenThread } from "@/features/conversations/hooks/use-open-thread";
import { openSchedulesDialog } from "@/features/schedules/store/use-schedules-dialog";

import { api } from "../../../../convex/_generated/api";
import { countUnread, toActivity, type ActivityItem } from "../lib/activity";

const useSeen = () =>
  useSeenThreads(useShallow(({ since, seen }) => ({ since, seen })));

/** How many things happened that the user hasn't looked at. */
export const useUnreadActivity = () => {
  const threads = useQuery(api.threadBoard.attention);
  const schedules = useQuery(api.schedules.failed);
  const seen = useSeen();
  useEffect(() => syncSeenThreads(), []);
  return useMemo(
    () => countUnread(threads ?? [], schedules ?? [], seen),
    [threads, schedules, seen],
  );
};

/** What happened, newest first; undefined while loading. */
export const useActivity = () => {
  const threads = useQuery(api.threadBoard.activity);
  const schedules = useQuery(api.schedules.failed);
  const seen = useSeen();
  const markManySeen = useSeenThreads((store) => store.markManySeen);
  const items = useMemo(
    () => threads && schedules && toActivity(threads, schedules, seen),
    [threads, schedules, seen],
  );
  return {
    items,
    markSeen: (seenItems: ActivityItem[]) =>
      markManySeen(seenItems.map(({ key, at }) => ({ threadId: key, at }))),
  };
};

/** Opens a thread where it matters, or the schedule that didn't run. */
export const useOpenActivity = () => {
  const router = useRouter();
  const pathname = usePathname();
  const openThread = useOpenThread();
  return ({ projectId, threadId, messageId }: ActivityItem) => {
    if (threadId) {
      openThread({ _id: threadId, projectId, messageId });
      return;
    }
    openSchedulesDialog(projectId);
    // The dialog is part of a project's pages.
    if (
      pathname !== agentHref(projectId) &&
      pathname !== editorHref(projectId)
    ) {
      router.push(agentHref(projectId));
    }
  };
};
