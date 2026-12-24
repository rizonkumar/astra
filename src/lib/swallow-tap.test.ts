import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { swallowTapOutside } from "./swallow-tap";

const outside = (pointerType: string) =>
  ({ detail: { originalEvent: { pointerType } } }) as CustomEvent<{
    originalEvent: PointerEvent;
  }>;

/** Whether a click on the page still does something. */
const clicks = (page: EventTarget) =>
  page.dispatchEvent(new Event("click", { cancelable: true }));

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it("takes the click of the tap that closed a menu, and only that one", () => {
  const page = new EventTarget();
  swallowTapOutside(outside("touch"), page);
  page.dispatchEvent(new Event("pointerup"));
  expect(clicks(page)).toBe(false);
  expect(clicks(page)).toBe(true);
});

it("leaves later taps alone when no click came", () => {
  const page = new EventTarget();
  swallowTapOutside(outside("touch"), page);
  page.dispatchEvent(new Event("pointerup"));
  vi.advanceTimersByTime(500);
  expect(clicks(page)).toBe(true);

  // The finger scrolled instead.
  swallowTapOutside(outside("touch"), page);
  page.dispatchEvent(new Event("pointercancel"));
  expect(clicks(page)).toBe(true);
});

it("does nothing for a mouse", () => {
  const page = new EventTarget();
  swallowTapOutside(outside("mouse"), page);
  expect(clicks(page)).toBe(true);
});
