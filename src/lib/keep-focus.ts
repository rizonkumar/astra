import { placeOf, successorOf, type FocusPlace } from "./focus-place";

/**
 * Keeps the keyboard's place in the page. Browsers drop the focus to the top
 * when the element that has it goes away (a deleted row, a pressed button
 * that another replaces) or turns off while it works ("Save", "Retry").
 * `watchFocus` runs once for the whole app and puts it back: on the button
 * once it is on again, or on what took the place of a removed one. A
 * component that knows better just moves focus itself; that always wins.
 */

const AREA =
  'main, aside, [role="dialog"], [role="alertdialog"], [role="tabpanel"]';
const DIALOG = '[role="dialog"], [role="alertdialog"]';
const FOCUSABLE =
  "a[href], button, input, textarea, select, summary, [tabindex]";
/** How long components have to move focus themselves. */
const GRACE_MS = 60;

const isOff = (element: Element) => element.hasAttribute("disabled");

const isUsable = (element: Element) =>
  !isOff(element) &&
  !element.closest("[inert], [aria-hidden=true]") &&
  element.getClientRects().length > 0;

/** Whether focus can go here without surprise: seen, on, and harmless. */
const isStop = (element: Element): element is HTMLElement =>
  element instanceof HTMLElement &&
  element.tabIndex >= 0 &&
  element.dataset.variant !== "destructive" &&
  isUsable(element);

const stopIn = (node: Element) =>
  (node.matches(FOCUSABLE) && isStop(node) ? node : null) ??
  [...node.querySelectorAll(FOCUSABLE)].find(isStop) ??
  null;

const elementPlace = (element: Element) =>
  placeOf(element, (node) => node.matches(AREA));

/** Nothing has focus, or only the dialog around, where Radix leaves it. */
export const isFocusNowhere = () => {
  const active = document.activeElement;
  return !active || active === document.body || active.matches(DIALOG);
};

/** Remembers an element to focus later, or what took its place by then. */
export const rememberFocus = (element: HTMLElement) => {
  const place = elementPlace(element);
  return () => (element.isConnected ? element : successorOf(place, stopIn));
};

let last: { element: HTMLElement; place: FocusPlace<Element> } | null = null;
/**
 * Someone with a mouse or finger looks elsewhere for what comes next. True at
 * first: a screen reader presses buttons without any key or pointer event.
 */
let keyboard = true;

/** How far back `previousFocus` looks. */
const TRAIL_LENGTH = 8;
/** What had the focus, oldest first. What the user left for nothing isn't in it. */
let trail: HTMLElement[] = [];
const leaveTrail = (element: EventTarget | null) => {
  trail = trail.filter((other) => other !== element);
};

/**
 * What had the focus last before a dialog that is closing now, so the keyboard
 * can go back there. A dialog still open keeps it inside.
 */
export const previousFocus = (closing: Element) => {
  const open = [
    ...document.querySelectorAll('[role$="dialog"][data-state="open"]'),
  ]
    .filter((dialog) => dialog !== closing)
    .at(-1);
  return trail.findLast(
    (element) =>
      element.isConnected &&
      isUsable(element) &&
      !element.closest('[data-state="closed"][role]') &&
      !closing.contains(element) &&
      (!open || open.contains(element)),
  );
};

/** What had the focus when it was lost: a button that is off, or gone. */
export const lostFocus = () =>
  keyboard && last && isFocusNowhere() ? last.element : null;

/** Whether a change concerns `element` itself: turned on or off, or moved. */
const touches = (change: MutationRecord, element: Element) =>
  change.type === "attributes"
    ? change.target === element
    : [...change.addedNodes].some((node) => node.contains(element));

export const watchFocus = () => {
  let timer: number | undefined;

  const onFocusIn = ({ target }: FocusEvent) => {
    if (!(target instanceof HTMLElement)) return;
    leaveTrail(target);
    trail = [...trail, target].slice(-TRAIL_LENGTH);
    // Radix focuses the dialog when what had the focus in it goes away.
    const area = last?.place.at(-1)?.parent;
    const fellBack = area && target.matches(DIALOG) && target.contains(area);
    if (!fellBack) {
      last = { element: target, place: elementPlace(target) };
    }
  };
  const onFocusOut = ({ target, relatedTarget }: FocusEvent) => {
    // Clicked beside it; not when only the window lost the focus.
    if (!relatedTarget && !keyboard && document.hasFocus()) leaveTrail(target);
  };
  const onKey = () => {
    keyboard = true;
  };
  const onPointer = () => {
    keyboard = false;
    last = null;
  };

  const giveBack = () => {
    if (!keyboard || !last || !isFocusNowhere()) return;
    const { element, place } = last;
    if (element.isConnected) {
      // Still off: turning it on is another change that comes back here.
      if (!isOff(element)) element.focus({ preventScroll: true });
      return;
    }
    last = null;
    successorOf(place, stopIn)?.focus();
  };
  const observer = new MutationObserver((changes) => {
    // Almost always: focus is where it was.
    if (!last || last.element === document.activeElement) return;
    const { element } = last;
    if (
      element.isConnected &&
      !changes.some((change) => touches(change, element))
    ) {
      return;
    }
    window.clearTimeout(timer);
    timer = window.setTimeout(giveBack, GRACE_MS);
  });

  document.addEventListener("focusin", onFocusIn);
  document.addEventListener("focusout", onFocusOut);
  document.addEventListener("keydown", onKey, true);
  document.addEventListener("pointerdown", onPointer, true);
  observer.observe(document.body, {
    attributes: true,
    attributeFilter: ["disabled"],
    childList: true,
    subtree: true,
  });
  return () => {
    window.clearTimeout(timer);
    document.removeEventListener("focusin", onFocusIn);
    document.removeEventListener("focusout", onFocusOut);
    document.removeEventListener("keydown", onKey, true);
    document.removeEventListener("pointerdown", onPointer, true);
    observer.disconnect();
    last = null;
    trail = [];
  };
};
