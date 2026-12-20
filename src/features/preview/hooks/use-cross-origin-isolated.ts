import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/** `window.crossOriginIsolated`, assumed true during SSR to avoid a flash. */
export const useCrossOriginIsolated = () =>
  useSyncExternalStore(
    subscribe,
    () => window.crossOriginIsolated,
    () => true,
  );
