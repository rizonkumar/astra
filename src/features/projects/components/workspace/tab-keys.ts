import type { KeyboardEvent } from "react";

/**
 * Arrow / Home / End keys for a `role="tablist"`: moves focus to the
 * neighbouring tab and activates it (automatic activation). Put it on the
 * tablist element; the tabs need `role="tab"`.
 */
export const handleTablistKeyDown = (event: KeyboardEvent<HTMLElement>) => {
  const keys = ["ArrowLeft", "ArrowRight", "Home", "End"];
  if (!keys.includes(event.key)) return;
  const tabs = [
    ...event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]'),
  ].filter((tab) => !tab.hasAttribute("disabled"));
  const current = tabs.indexOf(document.activeElement as HTMLElement);
  if (current === -1 || tabs.length === 0) return;
  event.preventDefault();
  let next = current;
  if (event.key === "ArrowRight") next = (current + 1) % tabs.length;
  else if (event.key === "ArrowLeft")
    next = (current - 1 + tabs.length) % tabs.length;
  else if (event.key === "Home") next = 0;
  else next = tabs.length - 1;
  tabs[next].focus();
  tabs[next].click();
};
