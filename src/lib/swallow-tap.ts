const CAPTURE = { capture: true };
/** A tap's click comes this soon after the finger lifts. */
const CLICK_WITHIN_MS = 400;

/**
 * For a menu's `onPointerDownOutside`. A tap beside an open menu only closes
 * it, as a click does. The menu is gone by the time the finger lifts, so the
 * browser's click would press whatever lies underneath.
 */
export const swallowTapOutside = (
  event: CustomEvent<{ originalEvent: PointerEvent }>,
  page: EventTarget = document,
) => {
  if (event.detail.originalEvent.pointerType !== "touch") return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const swallow = (click: Event) => {
    click.preventDefault();
    click.stopPropagation();
    stop();
  };
  const lifted = () => {
    timer = setTimeout(stop, CLICK_WITHIN_MS);
  };
  const stop = () => {
    clearTimeout(timer);
    page.removeEventListener("click", swallow, CAPTURE);
    page.removeEventListener("pointerup", lifted, CAPTURE);
    page.removeEventListener("pointercancel", stop, CAPTURE);
  };
  page.addEventListener("click", swallow, CAPTURE);
  page.addEventListener("pointerup", lifted, CAPTURE);
  page.addEventListener("pointercancel", stop, CAPTURE);
};
