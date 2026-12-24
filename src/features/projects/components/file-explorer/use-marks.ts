import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { Id } from "../../../../../convex/_generated/dataModel";
import { rangeBetween } from "./selection";

type FileId = Id<"files">;

export interface Marks {
  /** The rows picked together; empty while there is only the focused one. */
  ids: ReadonlySet<FileId>;
  /** Started from a row's menu: a press picks rows instead of opening them. */
  picking: boolean;
}

const NONE: Marks = { ids: new Set(), picking: false };

/**
 * The rows selected together. `getRowIds` lists the rows on screen, top to
 * bottom: only those can be picked.
 */
export const useMarks = (getRowIds: () => FileId[]) => {
  const [marks, setMarks] = useState(NONE);
  const marksRef = useRef(marks);
  useEffect(() => {
    marksRef.current = marks;
  });
  /** Where a range starts: the last row picked on its own. */
  const anchorRef = useRef<FileId | null>(null);

  const clear = useCallback(() => setMarks(NONE), []);

  /** Adds or removes a row; `from` is the one that was selected so far. */
  const toggle = useCallback(
    (id: FileId, from: FileId | null) => {
      const { ids, picking } = marksRef.current;
      const next = new Set(ids);
      const joins = ids.size === 0 && from !== null && from !== id;
      if (joins && getRowIds().includes(from)) next.add(from);
      if (!next.delete(id)) next.add(id);
      anchorRef.current = id;
      setMarks(next.size > 0 ? { ids: next, picking } : NONE);
    },
    [getRowIds],
  );

  /** Picks everything from the anchor (or `from`) to a row, and only that. */
  const extendTo = useCallback(
    (id: FileId, from: FileId | null) => {
      const { ids, picking } = marksRef.current;
      const rows = getRowIds();
      let anchor = ids.size === 0 ? from : anchorRef.current;
      if (!anchor || !rows.includes(anchor)) anchor = id;
      anchorRef.current = anchor;
      setMarks({ ids: new Set(rangeBetween(rows, anchor, id)), picking });
    },
    [getRowIds],
  );

  const markAll = useCallback(
    (focused: FileId) => {
      anchorRef.current = focused;
      const { picking } = marksRef.current;
      setMarks({ ids: new Set(getRowIds()), picking });
    },
    [getRowIds],
  );

  const startPicking = useCallback((id: FileId) => {
    anchorRef.current = id;
    const { ids, picking } = marksRef.current;
    setMarks({ ids: new Set(picking ? [...ids, id] : [id]), picking: true });
  }, []);

  /** Unpicks a row that went out of sight: folder closed, moved, deleted. */
  const drop = useCallback((id: FileId) => {
    setMarks((current) => {
      if (!current.ids.has(id)) return current;
      const ids = new Set(current.ids);
      ids.delete(id);
      return ids.size > 0 ? { ...current, ids } : NONE;
    });
  }, []);

  return useMemo(
    () => ({
      marks,
      marksRef,
      clear,
      toggle,
      extendTo,
      markAll,
      startPicking,
      drop,
    }),
    [marks, clear, toggle, extendTo, markAll, startPicking, drop],
  );
};
