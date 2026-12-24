/** What is needed of the page's elements, so this can be tested without one. */
export interface Focusable {
  isConnected: boolean;
  focus: (options?: FocusOptions) => void;
}

/**
 * Remembers where the keyboard focus was before it went into a message
 * (toast), and gives it back once: a message goes away with its button.
 */
export const createToastFocus = <T extends Focusable>() => {
  let origin: T | null = null;
  let inside = false;
  return {
    /** Focus arrived in the messages, or moved between them. */
    enter: (from: T | null) => {
      if (!inside) origin = from;
      inside = true;
    },
    /** Focus left them by itself: there is nothing to give back. */
    leave: () => {
      inside = false;
      origin = null;
    },
    giveBack: () => {
      const target = origin;
      const wasInside = inside;
      inside = false;
      origin = null;
      if (wasInside && target?.isConnected) {
        target.focus({ preventScroll: true });
      }
    },
  };
};

const MESSAGES = "[data-sonner-toaster]";

/** `closest` instead of `instanceof Element`: this also runs in tests. */
const inMessages = (target: unknown) =>
  typeof target === "object" &&
  target !== null &&
  "closest" in target &&
  typeof target.closest === "function" &&
  Boolean(target.closest(MESSAGES));

/**
 * Lets the keyboard reach the messages (Alt+T, then Tab) while a dialog, sheet
 * or menu is open. Radix listens on the document and pulls focus back into its
 * layer whenever it leaves; it doesn't get to hear of focus going into a
 * message. Focus leaving the messages for anywhere but the layer still goes
 * back there, so nothing behind it can be reached.
 *
 * Call it once, before any layer opens: listeners on one target run in the
 * order they were added. React's own come earlier still, so `onFocus` and
 * `onBlur` handlers keep working.
 */
export const letMessagesTakeFocus = (
  doc: EventTarget & { readonly activeElement: unknown },
  win: EventTarget,
) => {
  const onFocusIn = (event: Event) => {
    if (inMessages(event.target)) event.stopImmediatePropagation();
  };
  const onFocusOut = (event: Event) => {
    if ("relatedTarget" in event && inMessages(event.relatedTarget)) {
      event.stopImmediatePropagation();
    }
  };
  // Escape in a message folds the messages and goes back to the layer. Radix
  // closes its layer on any Escape that isn't handled yet.
  const onKeyDown = (event: Event) => {
    if ("key" in event && event.key === "Escape") {
      if (inMessages(doc.activeElement)) event.preventDefault();
    }
  };
  doc.addEventListener("focusin", onFocusIn);
  doc.addEventListener("focusout", onFocusOut);
  win.addEventListener("keydown", onKeyDown, { capture: true });
  return () => {
    doc.removeEventListener("focusin", onFocusIn);
    doc.removeEventListener("focusout", onFocusOut);
    win.removeEventListener("keydown", onKeyDown, { capture: true });
  };
};
