"use client";

import { useCallback, useEffect, useState } from "react";

/**
 * Copies text to the clipboard. `copied` is true for `resetMs` after a
 * successful copy only; a refused write (no permission, no focus) calls
 * `onError` instead of showing a false success. The timer is cleared on
 * unmount and on every new copy.
 */
export const useCopy = ({
  resetMs = 1_500,
  onError,
}: { resetMs?: number; onError?: () => void } = {}) => {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), resetMs);
    return () => window.clearTimeout(timer);
  }, [copied, resetMs]);

  const copy = useCallback(
    async (text: string) => {
      try {
        await navigator.clipboard.writeText(text);
        setCopied(true);
      } catch {
        onError?.();
      }
    },
    [onError],
  );

  return { copied, copy };
};
