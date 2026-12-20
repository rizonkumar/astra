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
import { useAgentUiStore } from "../store/use-agent-ui-store";
import { AgentSidebar } from "./agent-sidebar";

const isMod = (event: KeyboardEvent) => event.metaKey || event.ctrlKey;

/**
 * Agent layout frame: thread sidebar (a sheet on small screens) beside the
 * routed page. ⌘B toggles the sidebar, ⌘⇧O starts a new thread.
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
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isMod(event) || event.altKey) return;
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
        <aside aria-label="Threads" className="w-64 shrink-0 border-r">
          {sidebar(() => setSidebarOpen(false))}
        </aside>
      )}
      {!isDesktop && (
        <Sheet open={mobileSidebarOpen} onOpenChange={setMobileSidebarOpen}>
          <SheetContent side="left" className="w-[min(20rem,85vw)] gap-0 p-0">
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
