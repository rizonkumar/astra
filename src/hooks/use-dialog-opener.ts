import { useRef } from "react";

import { isFocusNowhere, previousFocus, rememberFocus } from "@/lib/keep-focus";

/** A menu closes as it opens a dialog: its button is what is there later. */
const outsideMenu = (element: HTMLElement): HTMLElement => {
  const menu = element.closest('[role="menu"]');
  const button = document.getElementById(
    menu?.getAttribute("aria-labelledby") ?? "",
  );
  return button ? outsideMenu(button) : element;
};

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
          ? rememberFocus(outsideMenu(activeElement))
          : null;
    },
    giveBack: (event: Event) => {
      const find = opener.current;
      opener.current = null;
      // Something else may have taken focus by now.
      if (event.defaultPrevented || !isFocusNowhere()) return;
      const closing = event.target;
      const target =
        find?.() ??
        // A field with autoFocus was quicker than `remember`, or a palette
        // that is gone by now had the focus.
        (closing instanceof Element ? previousFocus(closing) : null);
      if (!target) return;
      event.preventDefault();
      target.focus();
    },
  };
};
