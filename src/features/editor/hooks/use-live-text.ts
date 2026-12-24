import { useEffect, useState } from "react";

import type { Id } from "../../../../convex/_generated/dataModel";
import { getPendingContent, onFileEdited, onFileSaved } from "../lib/autosave";

/** The file's text as its editors show it, saved or not. */
export const useLiveText = (fileId: Id<"files">, saved: string) => {
  const [typed, setTyped] = useState(() => getPendingContent(fileId) ?? null);
  useEffect(() => {
    const stops = [
      onFileEdited((edited, content) => {
        if (edited === fileId) setTyped(content);
      }),
      onFileSaved((written, content) => {
        if (written === fileId) {
          setTyped((current) => (current === content ? null : current));
        }
      }),
    ];
    return () => stops.forEach((stop) => stop());
  }, [fileId]);
  return typed ?? saved;
};
