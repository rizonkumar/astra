/** However busy the page stays, it runs after this long. */
const LATEST_MS = 3_000;
/** Safari has no idle callback: about when a page has settled. */
const WITHOUT_IDLE_MS = 1_000;

/** Runs `work` once the browser has nothing better to do; returns its cancel. */
export const onIdle = (work: () => void) => {
  if ("requestIdleCallback" in window) {
    const handle = window.requestIdleCallback(work, { timeout: LATEST_MS });
    return () => window.cancelIdleCallback(handle);
  }
  const timer = setTimeout(work, WITHOUT_IDLE_MS);
  return () => clearTimeout(timer);
};
