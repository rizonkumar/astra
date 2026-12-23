import { useLayoutEffect, useRef } from "react";

/**
 * For a panel that goes away with focus inside it (its own Close button, a
 * shortcut): focus moves to the first element matching `selector` instead of
 * dropping to the top of the page. Does nothing when focus was elsewhere or
 * something else took it. Put the returned ref on the panel.
 */
export const useReturnFocus = <T extends HTMLElement>(selector: string) => {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const panel = ref.current;
    return () => {
      if (!panel?.contains(document.activeElement)) return;
      requestAnimationFrame(() => {
        const active = document.activeElement;
        if (active && active !== document.body) return;
        document.querySelector<HTMLElement>(selector)?.focus();
      });
    };
  }, [selector]);
  return ref;
};
