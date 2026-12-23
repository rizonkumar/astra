import type { DiffRow } from "@/lib/diff";

/** The row each block of added or removed lines starts at. */
export const changeStarts = (rows: readonly DiffRow[]) => {
  const starts: number[] = [];
  let inside = false;
  rows.forEach((row, index) => {
    const changed = row.kind === "line" && row.line.type !== "context";
    if (changed && !inside) starts.push(index);
    inside = changed;
  });
  return starts;
};

/**
 * The item `direction` steps to among `count`, wrapping around; `current` is
 * -1 before any step. Null when there is nothing to step through.
 */
export const stepIndex = (
  current: number,
  count: number,
  direction: 1 | -1,
) => {
  if (count === 0) return null;
  if (current < 0) return direction === 1 ? 0 : count - 1;
  return (current + direction + count) % count;
};

/** The closest ancestor that scrolls up and down, or null. */
const scrollerOf = (element: Element) => {
  let scroller = element.parentElement;
  while (scroller) {
    const { overflowY } = getComputedStyle(scroller);
    if (
      (overflowY === "auto" || overflowY === "scroll") &&
      scroller.scrollHeight > scroller.clientHeight
    ) {
      return scroller;
    }
    scroller = scroller.parentElement;
  }
  return null;
};

/**
 * Scrolls `row` to the middle of the list it is in, and nothing around it:
 * `scrollIntoView` would also move a sheet that only clips its content.
 */
export const centerInScroller = (row: Element | null | undefined) => {
  const scroller = row && scrollerOf(row);
  if (!row || !scroller) return;
  const line = row.getBoundingClientRect();
  const view = scroller.getBoundingClientRect();
  scroller.scrollBy({
    top: line.top + line.height / 2 - (view.top + view.height / 2),
  });
};

/** Scrolls down just enough to show the end of `element`, when it is cut off. */
export const revealInScroller = (element: Element | null | undefined) => {
  const scroller = element && scrollerOf(element);
  if (!element || !scroller) return;
  const hidden =
    element.getBoundingClientRect().bottom -
    scroller.getBoundingClientRect().bottom;
  if (hidden > 0) scroller.scrollBy({ top: hidden });
};
