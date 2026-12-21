import type { KeyboardEvent } from "react";

/**
 * Arrow-key (and Home/End) focus movement for a `role="tablist"`, with
 * wrap-around. Pair it with a roving `tabIndex` (0 on the selected tab, -1 on
 * the others) so the list is one Tab stop. Focus moves; Enter/Space selects.
 */
export const tablistKeyDown =
  (orientation: "horizontal" | "vertical") =>
  (event: KeyboardEvent<HTMLElement>) => {
    const [previousKey, nextKey] =
      orientation === "vertical"
        ? ["ArrowUp", "ArrowDown"]
        : ["ArrowLeft", "ArrowRight"];
    const tabs = [
      ...event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]'),
    ];
    const index = tabs.indexOf(document.activeElement as HTMLElement);
    if (index === -1 || tabs.length === 0) return;
    let target: number;
    if (event.key === nextKey) target = (index + 1) % tabs.length;
    else if (event.key === previousKey) {
      target = (index - 1 + tabs.length) % tabs.length;
    } else if (event.key === "Home") target = 0;
    else if (event.key === "End") target = tabs.length - 1;
    else return;
    event.preventDefault();
    tabs[target].focus();
  };
