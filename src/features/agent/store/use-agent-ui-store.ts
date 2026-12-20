import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

interface AgentUiStore {
  /** Desktop sidebar visibility (persisted). */
  sidebarOpen: boolean;
  /** Desktop changes panel visibility (persisted). */
  changesOpen: boolean;
  /** Sheets on small screens (not persisted). */
  mobileSidebarOpen: boolean;
  mobileChangesOpen: boolean;
  /** Projects the user collapsed or expanded in the sidebar. */
  expandedProjects: Record<string, boolean>;
  setSidebarOpen: (open: boolean) => void;
  setChangesOpen: (open: boolean) => void;
  setMobileSidebarOpen: (open: boolean) => void;
  setMobileChangesOpen: (open: boolean) => void;
  setProjectExpanded: (projectId: string, expanded: boolean) => void;
}

export const useAgentUiStore = create<AgentUiStore>()(
  persist(
    (set) => ({
      sidebarOpen: true,
      changesOpen: true,
      mobileSidebarOpen: false,
      mobileChangesOpen: false,
      expandedProjects: {},
      setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),
      setChangesOpen: (changesOpen) => set({ changesOpen }),
      setMobileSidebarOpen: (mobileSidebarOpen) => set({ mobileSidebarOpen }),
      setMobileChangesOpen: (mobileChangesOpen) => set({ mobileChangesOpen }),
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
      storage: createJSONStorage(() => localStorage),
      partialize: ({ sidebarOpen, changesOpen, expandedProjects }) => ({
        sidebarOpen,
        changesOpen,
        expandedProjects,
      }),
      skipHydration: true,
    },
  ),
);
