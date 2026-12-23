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
