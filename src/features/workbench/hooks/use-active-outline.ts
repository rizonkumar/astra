import { useEffect, useState } from "react";

import {
  getActiveOutline,
  getActiveLine,
  onActiveEditorChange,
  type ActiveOutline,
} from "@/features/editor/lib/editor-bridge";

/** Reading a long file's symbols takes a moment, so it waits for a pause. */
const TEXT_DELAY_MS = 250;

/**
 * The symbols of the file in the focused editor and the cursor's line, kept
 * up to date while `enabled`; null when no editor shows.
 */
export const useActiveOutline = (enabled: boolean) => {
  const [outline, setOutline] = useState<ActiveOutline | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let timer = 0;
    const read = () => {
      window.clearTimeout(timer);
      timer = 0;
      setOutline(getActiveOutline());
    };
    timer = window.setTimeout(read);
    const stop = onActiveEditorChange((change) => {
      if (change === "cursor") {
        // The lines of a list that is out of date don't match the cursor's.
        if (timer) return;
        const line = getActiveLine();
        setOutline((current) =>
          current && line !== null && current.line !== line
            ? { ...current, line }
            : current,
        );
        return;
      }
      window.clearTimeout(timer);
      timer = window.setTimeout(read, change === "editor" ? 0 : TEXT_DELAY_MS);
    });
    return () => {
      stop();
      window.clearTimeout(timer);
    };
  }, [enabled]);

  return outline;
};
