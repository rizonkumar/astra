import { useRef } from "react";

/**
 * Focus goes back to what opened a dialog when it closes. Radix does this only
 * for a dialog with a Trigger; one opened from state would drop focus to the
 * top of the page. Call `remember` as it opens and `giveBack` as it closes.
 */
export const useDialogOpener = () => {
  const opener = useRef<HTMLElement | null>(null);
  return {
    remember: () => {
      const { activeElement } = document;
      opener.current =
        activeElement instanceof HTMLElement && activeElement !== document.body
          ? activeElement
          : null;
    },
    giveBack: (event: Event) => {
      const target = opener.current;
      opener.current = null;
      // Something else may have taken focus, or the opener is gone by now.
      if (event.defaultPrevented || !target?.isConnected) return;
      if (document.activeElement && document.activeElement !== document.body) {
        return;
      }
      event.preventDefault();
      target.focus();
    },
  };
};
