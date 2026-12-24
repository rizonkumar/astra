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
  /** Lists archived threads at the foot of the sidebar (persisted). */
  showArchived: boolean;
  /** Desktop sidebar width in px, dragged from its edge (persisted). */
  sidebarWidth: number;
  /** The Overview's width in px once dragged; null: by the window (persisted). */
  overviewWidth: number | null;
  /** New threads run on their own branch (persisted; on by default). */
  newThreadOnBranch: boolean;
  /**
   * The collapsed rail's Search asked for the sidebar to open in search
   * mode; the sidebar reads and clears it when it mounts (not persisted).
   */
  searchRequested: boolean;
  /** Opens the sidebar straight into search. */
  requestSidebarSearch: () => void;
  clearSidebarSearchRequest: () => void;
  setNewThreadOnBranch: (onBranch: boolean) => void;
  setShowArchived: (show: boolean) => void;
  setSidebarWidth: (width: number) => void;
  setOverviewWidth: (width: number | null) => void;
  setSidebarOpen: (open: boolean) => void;
  setOverviewOpen: (open: boolean) => void;
  setOverviewView: (view: OverviewView) => void;
  setSidebarGrouping: (grouping: SidebarGrouping) => void;
  setBoardLayout: (layout: BoardLayout) => void;
  setMobileSidebarOpen: (open: boolean) => void;
  setMobileOverviewOpen: (open: boolean) => void;
  setProjectExpanded: (projectId: string, expanded: boolean) => void;
}

/** Desktop sidebar width bounds, in px. */
export const SIDEBAR_WIDTH = { min: 232, default: 288, max: 420 } as const;

/** The Overview's smallest width beside a thread, in px. */
export const OVERVIEW_WIDTH = { min: 320 } as const;

/** What is saved to localStorage; older versions saved less. */
type PersistedAgentUi = Partial<
  Pick<
    AgentUiStore,
    | "sidebarOpen"
    | "overviewOpen"
    | "overviewView"
    | "sidebarGrouping"
    | "boardLayout"
    | "expandedProjects"
    | "showArchived"
    | "sidebarWidth"
    | "overviewWidth"
    | "newThreadOnBranch"
  >
>;

export const useAgentUiStore = create<AgentUiStore>()(
  persist<AgentUiStore, [], [], PersistedAgentUi>(
    (set) => ({
      sidebarOpen: true,
      overviewOpen: false,
      overviewView: "summary",
      sidebarGrouping: "time",
      boardLayout: "board",
      mobileSidebarOpen: false,
      mobileOverviewOpen: false,
      expandedProjects: {},
      showArchived: false,
      sidebarWidth: SIDEBAR_WIDTH.default,
      overviewWidth: null,
      newThreadOnBranch: true,
      searchRequested: false,
      requestSidebarSearch: () =>
        set({ sidebarOpen: true, searchRequested: true }),
      clearSidebarSearchRequest: () => set({ searchRequested: false }),
      setNewThreadOnBranch: (newThreadOnBranch) => set({ newThreadOnBranch }),
      setShowArchived: (showArchived) => set({ showArchived }),
      setSidebarWidth: (width) =>
        set({
          sidebarWidth: Math.round(
            Math.min(SIDEBAR_WIDTH.max, Math.max(SIDEBAR_WIDTH.min, width)),
          ),
        }),
      setOverviewWidth: (overviewWidth) => set({ overviewWidth }),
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
        showArchived,
        sidebarWidth,
        overviewWidth,
        newThreadOnBranch,
      }) => ({
        sidebarOpen,
        overviewOpen,
        overviewView,
        sidebarGrouping,
        boardLayout,
        expandedProjects,
        showArchived,
        sidebarWidth,
        overviewWidth,
        newThreadOnBranch,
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
        };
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
