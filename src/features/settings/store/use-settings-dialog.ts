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

/** A page inside a section that a link can open directly. */
export type SettingsPage = "figma";

interface SettingsDialogState {
  isOpen: boolean;
  section: SettingsSection;
  /** What the section shows first; null for its own start. */
  page: SettingsPage | null;
  /** On mobile, whether the section itself shows or the list of sections. */
  mobileView: "list" | "detail";
  /** "My rules" as typed and not saved yet; kept while Settings is closed. */
  rulesDraft: string | null;
  setRulesDraft: (draft: string | null) => void;
  /** Opens settings, optionally on a section (e.g. "providers" from an "Add key" prompt). */
  open: (section?: SettingsSection, page?: SettingsPage) => void;
  setOpen: (isOpen: boolean) => void;
  setSection: (section: SettingsSection) => void;
  setMobileView: (view: "list" | "detail") => void;
}

export const useSettingsDialog = create<SettingsDialogState>((set) => ({
  isOpen: false,
  section: "providers",
  page: null,
  mobileView: "list",
  rulesDraft: null,
  setRulesDraft: (rulesDraft) => set({ rulesDraft }),
  open: (section, page) =>
    set((state) => ({
      isOpen: true,
      page: page ?? null,
      section: section ?? state.section,
      mobileView: section ? "detail" : "list",
    })),
  setOpen: (isOpen) => set({ isOpen }),
  setSection: (section) => set({ section, page: null }),
  setMobileView: (mobileView) => set({ mobileView }),
}));

/** Imperative helper for non-React callers (toasts, error handlers). */
export const openSettings = (section?: SettingsSection, page?: SettingsPage) =>
  useSettingsDialog.getState().open(section, page);
