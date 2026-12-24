import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import {
  APPEARANCE_STORAGE_KEY,
  DEFAULT_APPEARANCE,
  type AppearancePreferences,
} from "@/lib/appearance/options";
import { getAppliedThemeId } from "@/lib/appearance/runtime";
import { getTheme } from "@/lib/themes";

import { safeLocalStorage } from "../lib/safe-storage";

interface AppearanceStore extends AppearancePreferences {
  /** A theme shown live while hovering or arrowing through a picker; not saved. */
  previewTheme: string | null;
  setPreference: <Key extends keyof AppearancePreferences>(
    key: Key,
    value: AppearancePreferences[Key],
  ) => void;
  /**
   * Applies a theme. With Sync with OS on it becomes the preferred theme of
   * its kind (VS Code's autoDetectColorScheme), so the OS still decides.
   */
  setColorTheme: (id: string) => void;
  setPreviewTheme: (id: string | null) => void;
  reset: () => void;
}

// Annotated so the store's type doesn't depend on its own initializer.
const hasHydrated = (): boolean => useAppearance.persist.hasHydrated();

/** Colour theme, icon theme, fonts and sizes, persisted in this browser. */
export const useAppearance = create<AppearanceStore>()(
  persist(
    (set) => ({
      ...DEFAULT_APPEARANCE,
      previewTheme: null,
      setPreference: (key, value) => set({ [key]: value }),
      setColorTheme: (id) =>
        set((state) => {
          const kind = getTheme(id).kind;
          if (!state.syncWithOs) {
            return { colorTheme: id, previewTheme: null };
          }
          const preferred =
            kind === "dark"
              ? { preferredDarkTheme: id }
              : { preferredLightTheme: id };
          return { colorTheme: id, previewTheme: null, ...preferred };
        }),
      setPreviewTheme: (previewTheme) =>
        set((state) =>
          state.previewTheme === previewTheme ? state : { previewTheme },
        ),
      reset: () => set({ ...DEFAULT_APPEARANCE, previewTheme: null }),
    }),
    {
      name: APPEARANCE_STORAGE_KEY,
      // Nothing is written until the saved preferences have been read:
      // otherwise any early change (a preview cleared on mount) would save
      // the defaults over them.
      storage: createJSONStorage(() => safeLocalStorage(hasHydrated)),
      partialize: (state) =>
        Object.fromEntries(
          Object.keys(DEFAULT_APPEARANCE).map((key) => [
            key,
            state[key as keyof AppearancePreferences],
          ]),
        ) as unknown as AppearancePreferences,
      skipHydration: true,
    },
  ),
);

/** The theme to show when nothing is being previewed, given the OS scheme. */
export const resolveColorTheme = (
  state: AppearancePreferences,
  prefersDark: boolean,
) => {
  if (!state.syncWithOs) return state.colorTheme;
  return prefersDark ? state.preferredDarkTheme : state.preferredLightTheme;
};

/** Quick pick open state (⌘K ⌘T, "Preferences: Colour theme"). */
export const useThemePicker = create<{
  open: boolean;
  setOpen: (open: boolean) => void;
}>((set) => ({ open: false, setOpen: (open) => set({ open }) }));

export const openThemePicker = () => useThemePicker.getState().setOpen(true);

/**
 * Flips to the preferred theme of the other kind (Flint Light ↔ Flint Dark by
 * default) and turns Sync with OS off, so the choice sticks.
 */
export const toggleColorScheme = () => {
  const state = useAppearance.getState();
  const dark = getTheme(getAppliedThemeId()).kind === "dark";
  useAppearance.setState({
    syncWithOs: false,
    previewTheme: null,
    colorTheme: dark ? state.preferredLightTheme : state.preferredDarkTheme,
  });
};
