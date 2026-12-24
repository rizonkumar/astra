import { useCallback, useDeferredValue, useMemo, useState } from "react";

import { useProjectEntries } from "@/features/workbench/hooks/use-project-paths";

import type { Id } from "../../../../../convex/_generated/dataModel";
import { filterTree } from "./filter";

type FileId = Id<"files">;

const NONE: ReadonlySet<FileId> = new Set();
const UNTOUCHED: ReadonlyMap<FileId, boolean> = new Map();

/**
 * The filter over the tree. It has folders of its own that are open, so the
 * tree's stay the way they were.
 */
export const useTreeFilter = (projectId: Id<"projects">) => {
  const [isOpen, setOpen] = useState(false);
  const [text, setText] = useState("");
  /** Folders someone opened or closed among the matches. */
  const [toggled, setToggled] = useState(UNTOUCHED);
  const { entries, isComplete } = useProjectEntries(projectId, isOpen);
  // Typing stays ahead of a large project's rows.
  const query = useDeferredValue(text.trim());
  const found = useMemo(
    () => (query ? filterTree(entries, query) : null),
    [entries, query],
  );
  const result = text.trim() ? found : null;

  const expanded = useMemo(() => {
    if (!result) return NONE;
    const open = new Set(result.open);
    for (const [id, isFolderOpen] of toggled) {
      if (isFolderOpen) open.add(id);
      else open.delete(id);
    }
    return open;
  }, [result, toggled]);

  const change = useCallback((next: string) => {
    setText(next);
    setToggled(UNTOUCHED);
  }, []);
  const close = useCallback(() => {
    change("");
    setOpen(false);
  }, [change]);
  const setFolderOpen = useCallback(
    (id: FileId, open: boolean) =>
      setToggled((current) => new Map(current).set(id, open)),
    [],
  );
  const closeFolders = () =>
    setToggled(new Map([...expanded].map((id) => [id, false])));

  return {
    isOpen,
    open: useCallback(() => setOpen(true), []),
    close,
    text,
    change,
    /** Null while nothing is typed: the tree shows as it is. */
    result,
    /** `result` is still the one for what was typed before. */
    isStale: query !== text.trim(),
    entries,
    /** Every file has loaded, so what isn't found isn't there. */
    isComplete,
    expanded,
    setFolderOpen,
    closeFolders,
  };
};
