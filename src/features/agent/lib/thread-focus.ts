/**
 * Which thread link to focus for ↑ / ↓ / Home / End in a list of `count`
 * links, when `current` has focus (-1 when none does): ↓ starts at the first,
 * ↑ at the last, and neither wraps.
 */
export const nextFocusIndex = (key: string, current: number, count: number) => {
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  const step = key === "ArrowDown" ? 1 : -1;
  if (current === -1) return step === 1 ? 0 : count - 1;
  return Math.min(count - 1, Math.max(0, current + step));
};
