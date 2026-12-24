"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { useShortcuts } from "@/features/keybindings/use-shortcuts";
import { SettingsDialogHost } from "@/features/settings/components/settings-button";
import { useReturnFocus } from "@/hooks/use-return-focus";

import { useAgentRoute } from "../hooks/use-agent-route";
import { useIsDesktop } from "../hooks/use-media-query";
import { useNavSummary } from "../hooks/use-nav-summary";
import { focusNewThread } from "../lib/focus-new-thread";
import {
  syncSeenThreads,
  useMarkSeen,
  useThreadBoard,
} from "../lib/thread-state";
import { SIDEBAR_WIDTH, useAgentUiStore } from "../store/use-agent-ui-store";
import { AgentSidebar } from "./agent-sidebar";
import { AgentSidebarRail } from "./agent-sidebar-rail";

// Without `ssr: false` what is around it would be hidden while it loads.
const AgentPalette = dynamic(
  () => import("./agent-palette").then((module) => module.AgentPalette),
  { ssr: false },
);

/** The sidebar width a key asks for: ←/→ step, Home/End go to the bounds. */
const resizedWidth = (key: string, width: number) => {
  switch (key) {
    case "ArrowLeft":
      return width - RESIZE_STEP;
    case "ArrowRight":
      return width + RESIZE_STEP;
    case "Home":
      return SIDEBAR_WIDTH.min;
    case "End":
      return SIDEBAR_WIDTH.max;
    default:
      return null;
  }
};

/** Pixels a keyboard resize moves the sidebar edge. */
const RESIZE_STEP = 16;

/**
 * The sidebar's right edge: drag to resize between the min and max widths,
 * ←/→ with focus for keyboard users, double-click to reset.
 */
const ResizeHandle = () => {
  const width = useAgentUiStore((s) => s.sidebarWidth);
  const setWidth = useAgentUiStore((s) => s.setSidebarWidth);
  const start = useRef<{ x: number; width: number } | null>(null);

  const endDrag = () => {
    start.current = null;
    document.body.style.cursor = "";
  };
  // Unmounting mid-drag (the sidebar collapses) must not leave the cursor.
  useEffect(() => () => void (document.body.style.cursor = ""), []);

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize sidebar"
      aria-valuemin={SIDEBAR_WIDTH.min}
      aria-valuemax={SIDEBAR_WIDTH.max}
      aria-valuenow={width}
      tabIndex={0}
      onPointerDown={(event) => {
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        start.current = { x: event.clientX, width };
        document.body.style.cursor = "col-resize";
      }}
      onPointerMove={(event) => {
        if (!start.current) return;
        setWidth(start.current.width + event.clientX - start.current.x);
      }}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onLostPointerCapture={endDrag}
      onDoubleClick={() => setWidth(SIDEBAR_WIDTH.default)}
      onKeyDown={(event) => {
        const next = resizedWidth(event.key, width);
        if (next === null) return;
        event.preventDefault();
        setWidth(next);
      }}
      className="group/resize focus-visible:outline-ring absolute inset-y-0 -right-1 z-10 w-2 cursor-col-resize focus-visible:outline-2"
    >
      <span
        aria-hidden
        className="bg-border absolute inset-y-0 left-1/2 w-px -translate-x-1/2 opacity-0 transition-opacity duration-(--duration-fast) group-hover/resize:opacity-100 group-active/resize:opacity-100"
      />
    </div>
  );
};

/**
 * The sidebar or its rail. Swapping one for the other keeps keyboard focus on
 * the button that swaps them back.
 */
const DesktopSidebar = ({
  style,
  children,
}: {
  style?: CSSProperties;
  children: ReactNode;
}) => {
  const ref = useReturnFocus<HTMLElement>("[data-sidebar-toggle]");
  return (
    <aside
      ref={ref}
      aria-label="Sidebar"
      style={style}
      className="relative shrink-0 border-r"
    >
      {children}
    </aside>
  );
};

/** Marks the open thread as seen up to its latest activity. */
const useMarkActiveThreadSeen = (threadId: string | null) => {
  const board = useThreadBoard();
  useMarkSeen(threadId, board?.find((t) => t._id === threadId)?.updatedAt);
};

/**
 * Agent layout frame: sidebar (a drawer on small screens) beside the routed
 * page. ⌘K opens the palette, ⌘B toggles the sidebar, ⌘⌥B the Overview panel,
 * ⌘⇧O starts a new thread.
 */
export const AgentShell = ({ children }: { children: ReactNode }) => {
  const router = useRouter();
  const { projectId, threadId } = useAgentRoute();
  const { newThreadHref } = useNavSummary(projectId);
  const isDesktop = useIsDesktop();
  const sidebarOpen = useAgentUiStore((s) => s.sidebarOpen);
  const mobileSidebarOpen = useAgentUiStore((s) => s.mobileSidebarOpen);
  const setSidebarOpen = useAgentUiStore((s) => s.setSidebarOpen);
  const setMobileSidebarOpen = useAgentUiStore((s) => s.setMobileSidebarOpen);
  const sidebarWidth = useAgentUiStore((s) => s.sidebarWidth);

  // Before the effects of what is inside: a change they make to a store that
  // hasn't read its saved state yet would be saved over it.
  useLayoutEffect(() => {
    void useAgentUiStore.persist.rehydrate();
    return syncSeenThreads();
  }, []);
  useMarkActiveThreadSeen(threadId);

  const [paletteOpen, setPaletteOpen] = useState(false);

  useShortcuts([
    {
      id: "agentLayout.commandPalette",
      run: () => setPaletteOpen((open) => !open),
    },
    {
      id: "agentLayout.toggleOverview",
      run: () => {
        const store = useAgentUiStore.getState();
        if (isDesktop) store.setOverviewOpen(!store.overviewOpen);
        else store.setMobileOverviewOpen(!store.mobileOverviewOpen);
      },
    },
    {
      id: "agentLayout.toggleSidebar",
      run: () => {
        const store = useAgentUiStore.getState();
        if (isDesktop) store.setSidebarOpen(!store.sidebarOpen);
        else store.setMobileSidebarOpen(!store.mobileSidebarOpen);
      },
    },
    {
      id: "agentLayout.newThread",
      run: () => {
        router.push(newThreadHref);
        focusNewThread(newThreadHref);
      },
    },
  ]);

  // Stable, so the memoized sidebar rests while its edge is dragged.
  const closeMobile = useCallback(
    () => setMobileSidebarOpen(false),
    [setMobileSidebarOpen],
  );
  const collapse = useCallback(() => setSidebarOpen(false), [setSidebarOpen]);
  const sidebar = (onCollapse?: () => void) => (
    <AgentSidebar
      activeProjectId={projectId}
      activeThreadId={threadId}
      onNavigate={closeMobile}
      onCollapse={onCollapse}
    />
  );

  return (
    <div className="flex h-dvh w-full overflow-hidden [&_svg.lucide]:stroke-[1.5]">
      {isDesktop && sidebarOpen && (
        <DesktopSidebar key="open" style={{ width: sidebarWidth }}>
          {sidebar(collapse)}
          <ResizeHandle />
        </DesktopSidebar>
      )}
      {isDesktop && !sidebarOpen && (
        <DesktopSidebar key="rail">
          <AgentSidebarRail
            activeProjectId={projectId}
            activeThreadId={threadId}
            onExpand={() => setSidebarOpen(true)}
          />
        </DesktopSidebar>
      )}
      {!isDesktop && (
        <Sheet open={mobileSidebarOpen} onOpenChange={setMobileSidebarOpen}>
          <SheetContent
            side="left"
            className="w-[min(20rem,85vw)] gap-0 p-0 outline-none [&>button:last-child]:hidden"
            // Focus the drawer itself, not its first button: on a phone that
            // would open the Hide sidebar tooltip as the drawer slides in.
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              (event.currentTarget as HTMLElement | null)?.focus();
            }}
          >
            <SheetTitle className="sr-only">Threads</SheetTitle>
            <SheetDescription className="sr-only">
              Projects and their agent threads
            </SheetDescription>
            {/* Same Hide sidebar button as on desktop, so the drawer has a
                visible way out besides tapping the page behind it. */}
            {sidebar(() => setMobileSidebarOpen(false))}
          </SheetContent>
        </Sheet>
      )}
      <div className="flex min-w-0 flex-1 flex-col">{children}</div>
      <SettingsDialogHost />
      <AgentPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        projectId={projectId}
        threadId={threadId}
        isDesktop={isDesktop}
      />
    </div>
  );
};
