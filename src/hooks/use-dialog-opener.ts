import { useRef } from "react";

import { isFocusNowhere, rememberFocus } from "@/lib/keep-focus";

/**
 * Focus goes back to what opened a dialog when it closes. Radix does this only
 * for a dialog with a Trigger; one opened from state would drop focus to the
 * top of the page. When the dialog removed it (a deleted row), focus goes to
 * what took its place. Call `remember` as it opens and `giveBack` as it closes.
 */
export const useDialogOpener = () => {
  const opener = useRef<(() => HTMLElement | null) | null>(null);
  return {
    remember: () => {
      const { activeElement } = document;
      opener.current =
        activeElement instanceof HTMLElement && activeElement !== document.body
          ? rememberFocus(activeElement)
          : null;
    },
    giveBack: (event: Event) => {
      const find = opener.current;
      opener.current = null;
      // Something else may have taken focus by now.
      if (event.defaultPrevented || !isFocusNowhere()) return;
      const target = find?.();
      if (!target) return;
      event.preventDefault();
      target.focus();
    },
  };
};
