"use client";

import { useCallback, useState } from "react";

/**
 * Tracks whether an element is narrower than `maxWidth` pixels. Returns a
 * callback ref for the element and the current answer (false until measured).
 * Use it where a layout depends on the space it gets, not on the viewport.
 */
export const useIsNarrow = <T extends HTMLElement>(maxWidth: number) => {
  const [isNarrow, setIsNarrow] = useState(false);
  const ref = useCallback(
    (node: T | null) => {
      if (!node) return;
      const observer = new ResizeObserver(([entry]) => {
        setIsNarrow(entry.contentRect.width < maxWidth);
      });
      observer.observe(node);
      return () => observer.disconnect();
    },
    [maxWidth],
  );
  return [ref, isNarrow] as const;
};
