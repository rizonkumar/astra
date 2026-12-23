import { useCallback, useLayoutEffect, useRef } from "react";

/**
 * A function that never changes identity but always runs the newest
 * `callback`. For handlers passed down to memoized rows. Don't call it while
 * rendering.
 */
export const useStableCallback = <Args extends unknown[], Result>(
  callback: (...args: Args) => Result,
) => {
  const latest = useRef(callback);
  useLayoutEffect(() => {
    latest.current = callback;
  });
  return useCallback((...args: Args) => latest.current(...args), []);
};
