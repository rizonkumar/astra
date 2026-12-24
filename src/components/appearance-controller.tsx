"use client";

import { useEffect } from "react";

import { useAppearance } from "@/features/settings/store/use-appearance";
import { applyAppearance } from "@/lib/appearance/apply";
import {
  APPEARANCE_CONFIG,
  APPEARANCE_STORAGE_KEY,
  MORE_CONTRAST_QUERY,
} from "@/lib/appearance/options";
import { getAppliedThemeId, setAppliedThemeId } from "@/lib/appearance/runtime";

const DARK_QUERY = "(prefers-color-scheme: dark)";

/** The old next-themes choice, for people who picked light or system before themes existed. */
const migrateLegacyTheme = () => {
  try {
    if (localStorage.getItem(APPEARANCE_STORAGE_KEY)) return;
    const legacy = localStorage.getItem("theme");
    if (legacy === "light") {
      useAppearance.getState().setPreference("colorTheme", "flint-light");
    } else if (legacy === "system") {
      useAppearance.getState().setPreference("syncWithOs", true);
    }
  } catch {
    // Storage unavailable: keep the defaults.
  }
};

/**
 * Runs `change` with CSS transitions off, so a theme switch lands in one frame
 * instead of every surface fading at its own speed.
 */
const withoutTransitions = (change: () => void) => {
  const style = document.createElement("style");
  style.textContent = "*,*::before,*::after{transition:none!important}";
  document.head.appendChild(style);
  change();
  // Force a style flush before transitions come back.
  void getComputedStyle(document.body).opacity;
  requestAnimationFrame(() => requestAnimationFrame(() => style.remove()));
};

/**
 * Keeps <html> in step with the appearance store. The pre-paint script in
 * <head> applies the saved state on load; this re-applies on every change,
 * on live previews and when the OS switches between light and dark or asks for more contrast.
 */
export const AppearanceController = () => {
  useEffect(() => {
    setAppliedThemeId(getAppliedThemeId());
    const apply = () => {
      const state = useAppearance.getState();
      withoutTransitions(() =>
        setAppliedThemeId(
          applyAppearance(APPEARANCE_CONFIG, state, state.previewTheme),
        ),
      );
    };

    let cancelled = false;
    let unsubscribe = () => {};
    void Promise.resolve(useAppearance.persist.rehydrate()).then(() => {
      if (cancelled) return;
      migrateLegacyTheme();
      apply();
      unsubscribe = useAppearance.subscribe(apply);
    });

    const query = window.matchMedia(DARK_QUERY);
    const onSchemeChange = () => {
      if (useAppearance.getState().syncWithOs) apply();
    };
    query.addEventListener("change", onSchemeChange);
    const contrast = window.matchMedia(MORE_CONTRAST_QUERY);
    const onContrastChange = () => {
      if (useAppearance.getState().contrast === "system") apply();
    };
    contrast.addEventListener("change", onContrastChange);

    // Another tab changed the preferences.
    const onStorage = (event: StorageEvent) => {
      if (event.key === APPEARANCE_STORAGE_KEY) {
        void useAppearance.persist.rehydrate();
      }
    };
    window.addEventListener("storage", onStorage);

    return () => {
      cancelled = true;
      unsubscribe();
      query.removeEventListener("change", onSchemeChange);
      contrast.removeEventListener("change", onContrastChange);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  return null;
};
