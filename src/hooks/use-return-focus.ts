import { useLayoutEffect, useRef } from "react";

import { isFocusNowhere, lostFocus } from "@/lib/keep-focus";

/**
 * For a panel or form that goes away with focus inside it (its own Close or
 * Save button, a shortcut): focus moves to the first element matching
 * `selector` instead of dropping to the top of the page or dialog. Does
 * nothing when focus was elsewhere or something else took it. Put the returned
 * ref on the panel.
 */
export const useReturnFocus = <T extends HTMLElement>(selector: string) => {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const panel = ref.current;
    return () => {
      // A Save button that is off while it saves had the focus, too.
      if (!panel?.contains(lostFocus() ?? document.activeElement)) return;
      requestAnimationFrame(() => {
        if (!isFocusNowhere()) return;
        document.querySelector<HTMLElement>(selector)?.focus();
      });
    };
  }, [selector]);
  return ref;
};
