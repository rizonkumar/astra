import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

/** The right-hand Overview panel's tabs. */
export type OverviewView =
  "summary" | "changes" | "files" | "terminal" | "preview";

/** How the sidebar lists threads. */
export type SidebarGrouping = "project" | "time";

/** How `/agent` lists every thread. */
export type BoardLayout = "board" | "list";

interface AgentUiStore {
  /** Desktop sidebar visibility (persisted). */
  sidebarOpen: boolean;
  /** Desktop Overview panel visibility (persisted). */
  overviewOpen: boolean;
  overviewView: OverviewView;
  sidebarGrouping: SidebarGrouping;
  boardLayout: BoardLayout;
  /** Sheets on small screens (not persisted). */
  mobileSidebarOpen: boolean;
  mobileOverviewOpen: boolean;
  /** Projects the user collapsed or expanded in the sidebar. */
  expandedProjects: Record<string, boolean>;
  setSidebarOpen: (open: boolean) => void;
  setOverviewOpen: (open: boolean) => void;
  setOverviewView: (view: OverviewView) => void;
  setSidebarGrouping: (grouping: SidebarGrouping) => void;
  setBoardLayout: (layout: BoardLayout) => void;
  setMobileSidebarOpen: (open: boolean) => void;
  setMobileOverviewOpen: (open: boolean) => void;
  setProjectExpanded: (projectId: string, expanded: boolean) => void;
}

export const useAgentUiStore = create<AgentUiStore>()(
  persist(
    (set) => ({
      sidebarOpen: true,
      overviewOpen: false,
      overviewView: "summary",
      sidebarGrouping: "time",
      boardLayout: "board",
      mobileSidebarOpen: false,
      mobileOverviewOpen: false,
      expandedProjects: {},
      setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),
      setOverviewOpen: (overviewOpen) => set({ overviewOpen }),
      setOverviewView: (overviewView) => set({ overviewView }),
      setSidebarGrouping: (sidebarGrouping) => set({ sidebarGrouping }),
      setBoardLayout: (boardLayout) => set({ boardLayout }),
      setMobileSidebarOpen: (mobileSidebarOpen) => set({ mobileSidebarOpen }),
      setMobileOverviewOpen: (mobileOverviewOpen) =>
        set({ mobileOverviewOpen }),
      setProjectExpanded: (projectId, expanded) =>
        set((store) => ({
          expandedProjects: {
            ...store.expandedProjects,
            [projectId]: expanded,
          },
        })),
    }),
    {
      name: "flint-agent-layout",
      version: 2,
      storage: createJSONStorage(() => localStorage),
      partialize: ({
        sidebarOpen,
        overviewOpen,
        overviewView,
        sidebarGrouping,
        boardLayout,
        expandedProjects,
      }) => ({
        sidebarOpen,
        overviewOpen,
        overviewView,
        sidebarGrouping,
        boardLayout,
        expandedProjects,
      }),
      // v1 stored `changesOpen`; carry the rest over and start the panel closed.
      migrate: (persisted) => {
        const { sidebarOpen, expandedProjects } = (persisted ?? {}) as {
          sidebarOpen?: boolean;
          expandedProjects?: Record<string, boolean>;
        };
        return {
          sidebarOpen: sidebarOpen ?? true,
          expandedProjects: expandedProjects ?? {},
        } as AgentUiStore;
      },
      skipHydration: true,
    },
  ),
);

/** Opens the Overview panel on `view` (desktop panel or phone sheet). */
export const openOverview = (view: OverviewView, isDesktop: boolean) => {
  const store = useAgentUiStore.getState();
  store.setOverviewView(view);
  if (isDesktop) store.setOverviewOpen(true);
  else store.setMobileOverviewOpen(true);
};
