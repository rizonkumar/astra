import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import type { Id } from "../../../../../convex/_generated/dataModel";

export type MainView = "code" | "preview";
export type MobilePane = "files" | "code" | "preview" | "agent";
export type PanelTab =
  | "terminal"
  | "output"
  | "console"
  | "network"
  | "problems"
  | "checks"
  | "storage"
  | "database";

interface WorkspaceStore {
  hydrated: boolean;
  showAgent: boolean;
  showFiles: boolean;
  agentSize: number;
  filesSize: number;
  mainView: MainView;
  mobilePane: MobilePane;
  /** The project whose pane was chosen before its page opened. */
  mobilePaneFor: Id<"projects"> | null;
  /** Zen mode: only the editor; not persisted. */
  zen: boolean;
  /** Bottom panel (Terminal, Output, Console and so on), VS Code style. */
  showPanel: boolean;
  panelSize: number;
  panelTab: PanelTab;
  panelMaximized: boolean;
  setShowAgent: (show: boolean) => void;
  setShowFiles: (show: boolean) => void;
  setPaneSizes: (sizes: { agentSize?: number; filesSize?: number }) => void;
  setMainView: (view: MainView) => void;
  /** `openingFor` is the project whose page is about to open on `pane`. */
  setMobilePane: (pane: MobilePane, openingFor?: Id<"projects">) => void;
  /**
   * For a project's page that opens, or whose active file changes: shows the
   * file, unless another pane was chosen before the page opened.
   */
  showActiveFile: (projectId: Id<"projects">, hasFile: boolean) => void;
  setZen: (zen: boolean) => void;
  setShowPanel: (show: boolean) => void;
  setPanelSize: (size: number) => void;
  /** Shows the panel on `tab`. */
  openPanel: (tab: PanelTab) => void;
  setPanelMaximized: (maximized: boolean) => void;
}

/** IDE layout preferences, persisted per browser. */
export const useWorkspaceStore = create<WorkspaceStore>()(
  persist(
    (set) => ({
      hydrated: false,
      showAgent: true,
      showFiles: true,
      agentSize: 360,
      filesSize: 280,
      mainView: "code",
      mobilePane: "code",
      mobilePaneFor: null,
      zen: false,
      showPanel: false,
      panelSize: 240,
      panelTab: "terminal",
      panelMaximized: false,
      setShowAgent: (showAgent) => set({ showAgent }),
      setShowFiles: (showFiles) => set({ showFiles }),
      setPaneSizes: (sizes) => set(sizes),
      setMainView: (mainView) => set({ mainView }),
      setMobilePane: (mobilePane, openingFor) =>
        set({ mobilePane, mobilePaneFor: openingFor ?? null }),
      showActiveFile: (projectId, hasFile) =>
        set(({ mobilePane, mobilePaneFor }) => ({
          mobilePane:
            hasFile && mobilePaneFor !== projectId ? "code" : mobilePane,
          mobilePaneFor: null,
        })),
      setZen: (zen) => set({ zen }),
      setShowPanel: (showPanel) =>
        set(showPanel ? { showPanel } : { showPanel, panelMaximized: false }),
      setPanelSize: (panelSize) => set({ panelSize }),
      openPanel: (panelTab) => set({ showPanel: true, panelTab }),
      setPanelMaximized: (panelMaximized) => set({ panelMaximized }),
    }),
    {
      name: "flint-workspace",
      storage: createJSONStorage(() => localStorage),
      partialize: ({
        showAgent,
        showFiles,
        agentSize,
        filesSize,
        showPanel,
        panelSize,
        panelTab,
        panelMaximized,
      }) => ({
        showAgent,
        showFiles,
        agentSize,
        filesSize,
        showPanel,
        panelSize,
        panelTab,
        panelMaximized,
      }),
      skipHydration: true,
      onRehydrateStorage: () => () =>
        useWorkspaceStore.setState({ hydrated: true }),
    },
  ),
);
