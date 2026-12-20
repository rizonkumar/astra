import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

export type MainView = "code" | "preview";
export type MobilePane = "files" | "code" | "preview" | "agent";

interface WorkspaceStore {
  hydrated: boolean;
  showAgent: boolean;
  showFiles: boolean;
  agentSize: number;
  filesSize: number;
  mainView: MainView;
  mobilePane: MobilePane;
  /** Zen mode: only the editor; not persisted. */
  zen: boolean;
  setShowAgent: (show: boolean) => void;
  setShowFiles: (show: boolean) => void;
  setPaneSizes: (sizes: { agentSize?: number; filesSize?: number }) => void;
  setMainView: (view: MainView) => void;
  setMobilePane: (pane: MobilePane) => void;
  setZen: (zen: boolean) => void;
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
      zen: false,
      setShowAgent: (showAgent) => set({ showAgent }),
      setShowFiles: (showFiles) => set({ showFiles }),
      setPaneSizes: (sizes) => set(sizes),
      setMainView: (mainView) => set({ mainView }),
      setMobilePane: (mobilePane) => set({ mobilePane }),
      setZen: (zen) => set({ zen }),
    }),
    {
      name: "flint-workspace",
      storage: createJSONStorage(() => localStorage),
      partialize: ({ showAgent, showFiles, agentSize, filesSize }) => ({
        showAgent,
        showFiles,
        agentSize,
        filesSize,
      }),
      skipHydration: true,
      onRehydrateStorage: () => () =>
        useWorkspaceStore.setState({ hydrated: true }),
    },
  ),
);
