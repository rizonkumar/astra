import { create } from "zustand";

export type SettingsSection =
  | "appearance"
  | "editor"
  | "shortcuts"
  | "providers"
  | "models"
  | "local"
  | "agent"
  | "mcp"
  | "account"
  | "usage"
  | "about";

interface SettingsDialogState {
  isOpen: boolean;
  section: SettingsSection;
  /** Opens settings, optionally on a section (e.g. "providers" from an "Add key" prompt). */
  open: (section?: SettingsSection) => void;
  setOpen: (isOpen: boolean) => void;
  setSection: (section: SettingsSection) => void;
}

export const useSettingsDialog = create<SettingsDialogState>((set) => ({
  isOpen: false,
  section: "providers",
  open: (section) =>
    set((state) => ({ isOpen: true, section: section ?? state.section })),
  setOpen: (isOpen) => set({ isOpen }),
  setSection: (section) => set({ section }),
}));

/** Imperative helper for non-React callers (toasts, error handlers). */
export const openSettings = (section?: SettingsSection) =>
  useSettingsDialog.getState().open(section);
