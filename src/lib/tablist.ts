import type { KeyboardEvent } from "react";

/**
 * Arrow-key (and Home/End) focus movement for a `role="tablist"`, with
 * wrap-around, skipping disabled tabs. Pair it with a roving `tabIndex` (0 on
 * the selected tab, -1 on the others) so the list is one Tab stop. By default
 * focus moves and Enter/Space selects; with `activate` the newly focused tab
 * is also clicked (automatic activation).
 */
export const tablistKeyDown =
  (
    orientation: "horizontal" | "vertical" = "horizontal",
    { activate = false }: { activate?: boolean } = {},
  ) =>
  (event: KeyboardEvent<HTMLElement>) => {
    const [previousKey, nextKey] =
      orientation === "vertical"
        ? ["ArrowUp", "ArrowDown"]
        : ["ArrowLeft", "ArrowRight"];
    const tabs = [
      ...event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]'),
    ].filter((tab) => !tab.hasAttribute("disabled"));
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
    if (activate) tabs[target].click();
  };

/** The handler for tablists whose tabs switch on focus. */
export const handleTablistKeyDown = tablistKeyDown("horizontal", {
  activate: true,
});
