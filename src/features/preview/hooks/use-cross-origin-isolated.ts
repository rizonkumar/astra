import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/**
 * `window.crossOriginIsolated`. `serverValue` is what server rendering
 * assumes: true by default to avoid a flash of the "can't run" notice, false
 * for callers that must not register anything early.
 */
export const useCrossOriginIsolated = (serverValue = true) =>
  useSyncExternalStore(
    subscribe,
    () => window.crossOriginIsolated,
    () => serverValue,
  );
