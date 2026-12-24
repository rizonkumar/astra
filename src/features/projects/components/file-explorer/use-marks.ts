import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { rangeBetween } from "./selection";

export interface Marks<RowId extends string> {
  /** The rows picked together; empty while there is only the focused one. */
  ids: ReadonlySet<RowId>;
  /** Started from a row's menu: a press picks rows instead of opening them. */
  picking: boolean;
}

const NONE: Marks<never> = { ids: new Set<never>(), picking: false };

/**
 * The rows selected together. `getRowIds` lists the rows on screen, top to
 * bottom: only those can be picked.
 */
export const useMarks = <RowId extends string>(getRowIds: () => RowId[]) => {
  const [marks, setMarks] = useState<Marks<RowId>>(NONE);
  const marksRef = useRef(marks);
  useEffect(() => {
    marksRef.current = marks;
  });
  /** Where a range starts: the last row picked on its own. */
  const anchorRef = useRef<RowId | null>(null);

  const clear = useCallback(() => setMarks(NONE), []);

  /** Adds or removes a row; `from` is the one that was selected so far. */
  const toggle = useCallback(
    (id: RowId, from: RowId | null) => {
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
    (id: RowId, from: RowId | null) => {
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
    (focused: RowId) => {
      anchorRef.current = focused;
      const { picking } = marksRef.current;
      setMarks({ ids: new Set(getRowIds()), picking });
    },
    [getRowIds],
  );

  const startPicking = useCallback((id: RowId) => {
    anchorRef.current = id;
    const { ids, picking } = marksRef.current;
    setMarks({ ids: new Set(picking ? [...ids, id] : [id]), picking: true });
  }, []);

  /** Unpicks a row that went out of sight: folder closed, moved, deleted. */
  const drop = useCallback((id: RowId) => {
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
