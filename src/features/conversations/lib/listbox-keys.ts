/** The keys a combobox's list reacts to; a subset of React's `KeyboardEvent`. */
interface ListKeyEvent {
  key: string;
  shiftKey: boolean;
  metaKey: boolean;
  ctrlKey: boolean;
}

/** -1 for ArrowUp or ⇧Tab, 1 for ArrowDown, 0 for any other key. */
export const listboxStep = (event: ListKeyEvent): -1 | 0 | 1 => {
  if (event.key === "ArrowUp" || (event.key === "Tab" && event.shiftKey)) {
    return -1;
  }
  return event.key === "ArrowDown" ? 1 : 0;
};

/** The index `step` away from `active`, wrapping around a list of `count`. */
export const stepIndex = (active: number, step: -1 | 1, count: number) =>
  (active + step + count) % count;

/** Enter (without ⌘, Ctrl or ⇧) or Tab (without ⇧): choose the highlighted option. */
export const isPickKey = (event: ListKeyEvent) =>
  (event.key === "Enter" &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey) ||
  (event.key === "Tab" && !event.shiftKey);
