import { focusAgent } from "@/features/editor/lib/agent-bridge";

/**
 * After "New thread": when its page is already open nothing opens, so the
 * message field is given the focus here. Otherwise the page does that itself.
 */
export const focusNewThread = (href: string) => {
  if (window.location.pathname + window.location.search !== href) return;
  // On a phone this would only open the keyboard.
  if (window.matchMedia("(pointer: coarse)").matches) return;
  focusAgent();
};
