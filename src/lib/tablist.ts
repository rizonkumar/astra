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

const RADIO_STEP: Record<string, number> = {
  ArrowRight: 1,
  ArrowDown: 1,
  ArrowLeft: -1,
  ArrowUp: -1,
};

/**
 * Arrow keys for a `role="radiogroup"` made of buttons, with wrap-around.
 * Pair it with a roving `tabIndex`. Only focus moves; Space or Enter chooses,
 * so passing over an option never changes anything.
 */
export const handleRadiogroupKeyDown = (event: KeyboardEvent<HTMLElement>) => {
  const step = RADIO_STEP[event.key];
  const radios = [
    ...event.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]'),
  ];
  const index = radios.indexOf(document.activeElement as HTMLElement);
  if (step === undefined || index === -1) return;
  event.preventDefault();
  radios[(index + step + radios.length) % radios.length].focus();
};
