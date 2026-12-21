/**
 * The tab a key moves to in a horizontal tab list: ← / → step with wrap,
 * Home / End jump to the ends. Null for any other key.
 */
export const tabForKey = <T>(
  tabs: readonly T[],
  current: number,
  key: string,
): T | null => {
  if (tabs.length === 0) return null;
  switch (key) {
    case "ArrowRight":
      return tabs[(current + 1) % tabs.length];
    case "ArrowLeft":
      return tabs[(current - 1 + tabs.length) % tabs.length];
    case "Home":
      return tabs[0];
    case "End":
      return tabs[tabs.length - 1];
    default:
      return null;
  }
};
