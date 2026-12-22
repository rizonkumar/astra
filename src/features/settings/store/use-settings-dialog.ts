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
  /** On mobile, whether the section itself shows or the list of sections. */
  mobileView: "list" | "detail";
  /** Opens settings, optionally on a section (e.g. "providers" from an "Add key" prompt). */
  open: (section?: SettingsSection) => void;
  setOpen: (isOpen: boolean) => void;
  setSection: (section: SettingsSection) => void;
  setMobileView: (view: "list" | "detail") => void;
}

export const useSettingsDialog = create<SettingsDialogState>((set) => ({
  isOpen: false,
  section: "providers",
  mobileView: "list",
  open: (section) =>
    set((state) => ({
      isOpen: true,
      section: section ?? state.section,
      mobileView: section ? "detail" : "list",
    })),
  setOpen: (isOpen) => set({ isOpen }),
  setSection: (section) => set({ section }),
  setMobileView: (mobileView) => set({ mobileView }),
}));

/** Imperative helper for non-React callers (toasts, error handlers). */
export const openSettings = (section?: SettingsSection) =>
  useSettingsDialog.getState().open(section);
