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
