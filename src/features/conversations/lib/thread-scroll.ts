import type { StickToBottomContext } from "use-stick-to-bottom";

type Stick = Pick<StickToBottomContext, "scrollRef" | "state" | "stopScroll">;

/**
 * Scrolls the thread to `top` and lets go of its end. Moving down near the
 * end would make it stick again, and a streaming reply would then pull the
 * page away; recording the place first makes the move no scroll of the user's.
 */
export const scrollThreadTo = (
  { scrollRef, state, stopScroll }: Stick,
  top: number,
) => {
  const scroller = scrollRef.current;
  if (!scroller) return;
  stopScroll();
  scroller.scrollTop = top;
  state.lastScrollTop = scroller.scrollTop;
};

/** Pixels left below what is shown. */
export const isAtEnd = (scroller: HTMLElement) =>
  scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop < 4;

/** How long a message that was jumped to stays marked. */
const MARK_MS = 2_500;

/** Tints a message for a moment, so the eye finds it. */
export const markMessage = (node: HTMLElement) => {
  node.dataset.focused = "";
  window.setTimeout(() => delete node.dataset.focused, MARK_MS);
};
