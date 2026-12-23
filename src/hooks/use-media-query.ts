import { useCallback, useSyncExternalStore } from "react";

/**
 * Subscribes to a CSS media query. Returns `serverValue` during SSR and the
 * first client render so callers can avoid layout flashes.
 */
export const useMediaQuery = <T extends boolean | null = boolean>(
  query: string,
  serverValue: T = false as T,
): boolean | T => {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const media = window.matchMedia(query);
      media.addEventListener("change", onChange);
      return () => media.removeEventListener("change", onChange);
    },
    [query],
  );

  return useSyncExternalStore<boolean | T>(
    subscribe,
    () => window.matchMedia(query).matches,
    () => serverValue,
  );
};

/** The user asked the system for less motion. */
export const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";
