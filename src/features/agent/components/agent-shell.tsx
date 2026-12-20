"use client";

import { useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";

import { useAgentRoute } from "../hooks/use-agent-route";
import { useIsDesktop } from "../hooks/use-media-query";
import { agentHref } from "../lib/routes";
import { useSeenThreads, useThreadBoard } from "../lib/thread-state";
import { useAgentUiStore } from "../store/use-agent-ui-store";
import { AgentSidebar } from "./agent-sidebar";

const isMod = (event: KeyboardEvent) => event.metaKey || event.ctrlKey;

/** Marks the open thread as seen up to its latest activity. */
const useMarkActiveThreadSeen = (threadId: string | null) => {
  const board = useThreadBoard();
  const markSeen = useSeenThreads((s) => s.markSeen);
  const updatedAt = board?.find((t) => t._id === threadId)?.updatedAt;
  useEffect(() => {
    if (threadId && updatedAt) markSeen(threadId, updatedAt);
  }, [markSeen, threadId, updatedAt]);
};

/**
 * Agent layout frame: sidebar (a drawer on small screens) beside the routed
 * page. ⌘B toggles the sidebar, ⌘⌥B the Overview panel, ⌘⇧O starts a new
 * thread.
 */
export const AgentShell = ({ children }: { children: ReactNode }) => {
  const router = useRouter();
  const { projectId, threadId } = useAgentRoute();
  const isDesktop = useIsDesktop();
  const sidebarOpen = useAgentUiStore((s) => s.sidebarOpen);
  const mobileSidebarOpen = useAgentUiStore((s) => s.mobileSidebarOpen);
  const setSidebarOpen = useAgentUiStore((s) => s.setSidebarOpen);
  const setMobileSidebarOpen = useAgentUiStore((s) => s.setMobileSidebarOpen);

  useEffect(() => {
    void useAgentUiStore.persist.rehydrate();
    void useSeenThreads.persist.rehydrate();
  }, []);
  useMarkActiveThreadSeen(threadId);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isMod(event)) return;
      if (event.altKey) {
        if (event.code === "KeyB" && !event.shiftKey) {
          event.preventDefault();
          const store = useAgentUiStore.getState();
          if (isDesktop) store.setOverviewOpen(!store.overviewOpen);
          else store.setMobileOverviewOpen(!store.mobileOverviewOpen);
        }
        return;
      }
      if (event.code === "KeyB" && !event.shiftKey) {
        event.preventDefault();
        const store = useAgentUiStore.getState();
        if (isDesktop) store.setSidebarOpen(!store.sidebarOpen);
        else store.setMobileSidebarOpen(!store.mobileSidebarOpen);
      }
      if (event.code === "KeyO" && event.shiftKey) {
        event.preventDefault();
        router.push(agentHref(projectId ?? undefined));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isDesktop, projectId, router]);

  const sidebar = (onCollapse?: () => void) => (
    <AgentSidebar
      activeProjectId={projectId}
      activeThreadId={threadId}
      onNavigate={() => setMobileSidebarOpen(false)}
      onCollapse={onCollapse}
    />
  );

  return (
    <div className="flex h-dvh w-full overflow-hidden [&_svg.lucide]:stroke-[1.5]">
      {isDesktop && sidebarOpen && (
        <aside aria-label="Sidebar" className="w-72 shrink-0 border-r">
          {sidebar(() => setSidebarOpen(false))}
        </aside>
      )}
      {!isDesktop && (
        <Sheet open={mobileSidebarOpen} onOpenChange={setMobileSidebarOpen}>
          <SheetContent
            side="left"
            className="w-[min(20rem,85vw)] gap-0 p-0 [&>button:last-child]:hidden"
          >
            <SheetTitle className="sr-only">Threads</SheetTitle>
            <SheetDescription className="sr-only">
              Projects and their agent threads
            </SheetDescription>
            {sidebar()}
          </SheetContent>
        </Sheet>
      )}
      <div className="flex min-w-0 flex-1 flex-col">{children}</div>
    </div>
  );
};
