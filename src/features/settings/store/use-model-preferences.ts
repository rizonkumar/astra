import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import type { ProviderId } from "@/lib/ai/model-ref";

import { followOtherTabs } from "../lib/follow-tabs";
import { safeLocalStorage } from "../lib/safe-storage";

interface ModelPreferences {
  /** Favourite model refs, in ⌘1–⌘9 order. */
  favorites: string[];
  /** Model refs hidden from the picker (Settings → Providers). */
  hiddenModels: string[];
  /** Providers switched off in Settings → Providers; hidden from the picker. */
  disabledProviders: ProviderId[];
  toggleFavorite: (ref: string) => void;
  setModelHidden: (ref: string, hidden: boolean) => void;
  setProviderEnabled: (provider: ProviderId, enabled: boolean) => void;
}

/** The picker's ⌘1–⌘9 favourites. */
export const MAX_FAVORITES = 9;

export const toggle = <T>(list: T[], value: T, on: boolean) => {
  if (!on) return list.filter((item) => item !== value);
  return list.includes(value) ? list : [...list, value];
};

/** Picker preferences kept in this browser. */
export const useModelPreferences = create<ModelPreferences>()(
  persist(
    (set) => ({
      favorites: [],
      hiddenModels: [],
      disabledProviders: [],
      toggleFavorite: (ref) =>
        set((state) => ({
          favorites: toggle(
            state.favorites,
            ref,
            !state.favorites.includes(ref),
          ).slice(0, MAX_FAVORITES),
        })),
      setModelHidden: (ref, hidden) =>
        set((state) => ({
          hiddenModels: toggle(state.hiddenModels, ref, hidden),
        })),
      setProviderEnabled: (provider, enabled) =>
        set((state) => ({
          disabledProviders: toggle(
            state.disabledProviders,
            provider,
            !enabled,
          ),
        })),
    }),
    {
      name: "flint-model-preferences",
      storage: createJSONStorage(() => safeLocalStorage()),
      // Read on the client after mount (see rehydrateModelPreferences) so the
      // server render and the first client render agree.
      skipHydration: true,
    },
  ),
);

followOtherTabs(useModelPreferences);

export const rehydrateModelPreferences = () =>
  void useModelPreferences.persist.rehydrate();
