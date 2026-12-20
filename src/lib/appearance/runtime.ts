"use client";

import { useSyncExternalStore } from "react";

import { getTheme, type ThemeDefinition } from "@/lib/themes";

/**
 * The theme currently on <html> (including a live preview), for code that
 * reads tokens itself: CodeMirror, xterm, Clerk, sonner.
 */
let applied: string | null = null;
const listeners = new Set<() => void>();

export const getAppliedThemeId = () =>
  applied ??
  (typeof document === "undefined"
    ? "flint-dark"
    : (document.documentElement.dataset.theme ?? "flint-dark"));

export const setAppliedThemeId = (id: string) => {
  if (id === applied) return;
  applied = id;
  listeners.forEach((listener) => listener());
};

export const subscribeAppliedTheme = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const useAppliedThemeId = () =>
  useSyncExternalStore(
    subscribeAppliedTheme,
    getAppliedThemeId,
    () => "flint-dark",
  );

export const useAppliedTheme = (): ThemeDefinition =>
  getTheme(useAppliedThemeId());

/** "dark" or "light", following the applied theme. */
export const useColorScheme = () => useAppliedTheme().kind;
