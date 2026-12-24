"use client";

import { useSyncExternalStore } from "react";

import { getTheme, type ThemeDefinition } from "@/lib/themes";

/**
 * The theme currently on <html> (including a live preview), for code that
 * reads tokens itself: CodeMirror, xterm, Clerk, sonner.
 */
let applied: string | null = null;
let appliedContrast: string | null = null;
const listeners = new Set<() => void>();

export const getAppliedThemeId = () =>
  applied ??
  (typeof document === "undefined"
    ? "flint-dark"
    : (document.documentElement.dataset.theme ?? "flint-dark"));

const contrastNow = () =>
  typeof document === "undefined"
    ? "normal"
    : (document.documentElement.dataset.contrast ?? "normal");

/** Call after <html> changed: tells everyone when the colours are others now. */
export const setAppliedThemeId = (id: string) => {
  const contrast = contrastNow();
  if (id === applied && contrast === appliedContrast) return;
  applied = id;
  appliedContrast = contrast;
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

/** Changes with every change of the colours: for what is drawn from them. */
export const useColorKey = () =>
  useSyncExternalStore(
    subscribeAppliedTheme,
    () => `${getAppliedThemeId()} ${contrastNow()}`,
    () => "flint-dark normal",
  );

export const useAppliedTheme = (): ThemeDefinition =>
  getTheme(useAppliedThemeId());

/** "dark" or "light", following the applied theme. */
export const useColorScheme = () => useAppliedTheme().kind;
