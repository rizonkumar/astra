"use client";

import {
  ChevronRightIcon,
  FilePlusIcon,
  FolderInputIcon,
  FolderPlusIcon,
  ListCollapseIcon,
  ListFilterIcon,
  MessageSquarePlusIcon,
  Trash2Icon,
  UploadIcon,
  XIcon,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { toast } from "sonner";

import { EmptyState } from "@/components/empty-state";
import { BranchExplorerSection } from "@/features/branches/components/branch-explorer-section";
import { Button } from "@/components/ui/button";
import { useEditor } from "@/features/editor/hooks/use-editor";
import { useAiFeatures } from "@/features/editor/store/use-editor-preferences";
import { useEditorStore } from "@/features/editor/store/use-editor-store";
import { revealInEditor } from "@/features/editor/lib/editor-bridge";
import { isApplePlatform } from "@/features/keybindings/core";
import { matchesCommand } from "@/features/keybindings/use-shortcuts";
import {
  isDesktopViewport,
  showMainView,
} from "@/features/workbench/lib/workspace";
import { useShortcutText } from "@/features/workbench/components/keybinding-kbd";
import { useWorkbenchStore } from "@/features/workbench/store/use-workbench-store";
import { cn } from "@/lib/utils";
import { usePresent } from "@/features/members/hooks/use-presence";

import type { Id } from "../../../../../convex/_generated/dataModel";
import {
  useCreateFile,
  useCreateFolder,
  useFile,
  useFilePath,
  useFolderContents,
  useMoveFile,
  useMoveFiles,
} from "../../hooks/use-files";
import { useProject } from "../../hooks/use-projects";
import { IconButton } from "../workspace/icon-button";
import { useLatestRun } from "../workspace/use-latest-run";
import { filterRowId } from "./constants";
import { getMutationErrorMessage } from "./errors";
import {
  ExplorerActionsContext,
  ExplorerStateContext,
  type CreatingState,
  type EntryType,
  type ExplorerActions,
  type ExplorerState,
  type SelectedEntry,
} from "./explorer-context";
import { filterTree, nextMatch, wayTo, type TreeFilter } from "./filter";
import { FilterBar } from "./filter-bar";
import { LoadingRow } from "./loading-row";
import { MoveDialog } from "./move-dialog";
import { canTakeFocus } from "./name-input";
import { OpenEditors } from "./open-editors";
import { rowAfterDelete, topmost, type TreeEntry } from "./selection";
import { TreeChildren, useDropTarget } from "./tree";
import { useAddToAgent } from "./use-add-to-agent";
import { useDeleteEntries } from "./use-delete-entries";
import { useMarks } from "./use-marks";
import { useTreeFilter } from "./use-tree-filter";
import { useUpload } from "./use-upload";

type FileId = Id<"files">;

/** How long a reveal waits for lazily loaded folders to render the row. */
const REVEAL_FRAMES = 60;

/** The last reveal request handled, by any explorer. */
let lastReveal = 0;

const rowsIn = (tree: HTMLElement) => [
  ...tree.querySelectorAll<HTMLElement>('[role="treeitem"]'),
];

const idOf = (row: HTMLElement) => row.dataset.id as FileId;

const entryOf = (row: HTMLElement): TreeEntry => ({
  _id: idOf(row),
  type: row.dataset.type === "folder" ? "folder" : "file",
  parentId: (row.dataset.folderId || undefined) as FileId | undefined,
  name: row.dataset.name ?? "",
  path: row.dataset.path ?? "",
  binary: row.dataset.binary === "true",
});

/** Rows that can be selected together (see `isPickable` in `tree.tsx`). */
const isPickable = (row: HTMLElement) => row.dataset.pickable !== "false";

const RootDropZone = ({
  scrollRef,
  children,
}: {
  scrollRef: RefObject<HTMLDivElement | null>;
  children: ReactNode;
}) => {
  const { isOver, handlers } = useDropTarget(undefined, "");
  return (
    <div
      ref={scrollRef}
      {...handlers}
      className={cn(
        "relative min-h-0 flex-1 overflow-auto pb-6",
        isOver && "tree-folder-drop",
      )}
    >
      {children}
    </div>
  );
};

interface MarksBarProps {
  count: number;
  /** Left out when the person can't do it. */
  onAdd?: () => void;
  onMove?: () => void;
  onDelete?: () => void;
  onClear: () => void;
}

/** Takes the section header's place while rows are selected together. */
const MarksBar = ({
  count,
  onAdd,
  onMove,
  onDelete,
  onClear,
}: MarksBarProps) => {
  const moveShortcut = useShortcutText("explorer.moveTo");
  const addShortcut = useShortcutText("explorer.addToAgent");
  const size = "size-6 pointer-coarse:size-10";
  return (
    <div
      role="group"
      aria-label="Selected files"
      className="flex min-w-0 flex-1 items-center"
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        onClear();
      }}
    >
      <span className="text-foreground/85 min-w-0 flex-1 truncate pl-4 text-xs tabular-nums">
        {count} selected
      </span>
      {onAdd && (
        <IconButton
          label="Add to agent context"
          shortcut={addShortcut}
          className={size}
          onClick={onAdd}
        >
          <MessageSquarePlusIcon />
        </IconButton>
      )}
      {onMove && (
        <IconButton
          label="Move to folder"
          shortcut={moveShortcut}
          className={size}
          onClick={onMove}
        >
          <FolderInputIcon />
        </IconButton>
      )}
      {onDelete && (
        <IconButton label="Delete" className={size} onClick={onDelete}>
          <Trash2Icon />
        </IconButton>
      )}
      <IconButton
        label="Clear selection"
        shortcut="Esc"
        className={size}
        onClick={onClear}
      >
        <XIcon />
      </IconButton>
    </div>
  );
};

/** The matches, or what to say when there are none, or too many to show. */
const FilterNotes = ({
  filter: { matches, total },
  query,
  isLoading,
  onClear,
  children,
}: {
  filter: TreeFilter;
  query: string;
  isLoading: boolean;
  onClear: () => void;
  children: ReactNode;
}) => {
  if (total === 0) {
    return isLoading ? (
      <LoadingRow level={0} rows={3} />
    ) : (
      <EmptyState
        size="inline"
        className="px-4 py-3 [&_p]:max-w-full"
        action={
          <Button size="sm" variant="outline" onClick={onClear}>
            Clear filter
          </Button>
        }
      >
        <span className="break-words">No files match “{query}”.</span>
      </EmptyState>
    );
  }
  return (
    <>
      {children}
      {total > matches.length && (
        <p className="text-faint-foreground px-4 py-2 text-xs leading-5">
          The first {matches.length} of {total} matches. Type more to see the
          others.
        </p>
      )}
    </>
  );
};

/** Every folder that holds one of `paths`, as "a", "a/b", … */
const foldersOf = (paths: ReadonlySet<string>) => {
  const folders = new Set<string>();
  for (const path of paths) {
    const segments = path.split("/");
    for (let index = 1; index < segments.length; index++) {
      folders.add(segments.slice(0, index).join("/"));
    }
  }
  return folders;
};

/**
 * Focuses the row for `fileId` once its folders have rendered it. Returns a
 * function that stops waiting.
 */
const focusRowWhenRendered = (
  getTree: () => HTMLElement | null,
  fileId: FileId,
) => {
  let frames = 0;
  let frame = 0;
  const attempt = () => {
    const row = getTree()?.querySelector<HTMLElement>(
      `[role="treeitem"][data-id="${CSS.escape(fileId)}"]`,
    );
    if (row) {
      row.scrollIntoView({ block: "nearest" });
      row.focus({ preventScroll: true });
      return;
    }
    if (++frames < REVEAL_FRAMES) frame = requestAnimationFrame(attempt);
  };
  frame = requestAnimationFrame(attempt);
  return () => cancelAnimationFrame(frame);
};

/**
 * Selects the field's text once it can have focus: on a phone its pane may
 * only be coming into view. Returns a function that stops waiting.
 */
const selectWhenShown = (getField: () => HTMLInputElement | null) => {
  let frames = 0;
  let frame = 0;
  const attempt = () => {
    const field = getField();
    field?.focus();
    if (field && document.activeElement === field) field.select();
    else if (++frames < REVEAL_FRAMES) frame = requestAnimationFrame(attempt);
  };
  frame = requestAnimationFrame(attempt);
  return () => cancelAnimationFrame(frame);
};

export const FileExplorer = ({ projectId }: { projectId: Id<"projects"> }) => {
  const project = useProject(projectId);
  const canEdit = project?.role !== "viewer";
  const present = usePresent(projectId);
  const aiFeatures = useAiFeatures();
  const rootFiles = useFolderContents({ projectId });
  const { activeTabId } = useEditor(projectId);
  const activeFile = useFile(activeTabId);
  const activePath = useFilePath(activeTabId);
  const { changedPaths } = useLatestRun(projectId);

  const createFile = useCreateFile();
  const createFolder = useCreateFolder();
  const moveFile = useMoveFile();
  const moveFiles = useMoveFiles();
  const deleteEntries = useDeleteEntries(projectId);
  const addToAgent = useAddToAgent(projectId);
  const upload = useUpload(projectId);

  const treeRef = useRef<HTMLDivElement>(null);
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const [expanded, setExpandedSet] = useState<ReadonlySet<FileId>>(new Set());
  const [selectedItem, setSelectedItem] = useState<SelectedEntry | null>(null);
  const [renamingId, setRenamingId] = useState<FileId | null>(null);
  const [creating, setCreating] = useState<CreatingState | null>(null);
  const [toMove, setToMove] = useState<readonly TreeEntry[] | null>(null);
  const [revealedPath, setRevealedPath] = useState(activePath);
  const [revealId, setRevealId] = useState<FileId | null>(null);
  const [treeCollapsed, setTreeCollapsed] = useState(false);
  const revealPath = useFilePath(revealId);

  const filter = useTreeFilter(projectId);
  const { result: matching, setFolderOpen, close: closeFilter } = filter;
  const isFiltering = matching !== null;
  const filterShortcut = useShortcutText("explorer.filter");
  const filterRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  /** How the tree was when the filter started. */
  const beforeFilter = useRef<{
    item: SelectedEntry | null;
    fileId: FileId | null;
    top: number;
  } | null>(null);

  const getRowIds = useCallback(
    () =>
      treeRef.current
        ? rowsIn(treeRef.current).filter(isPickable).map(idOf)
        : [],
    [],
  );
  const {
    marks,
    marksRef,
    clear: clearMarks,
    toggle: toggleMark,
    extendTo: extendMarksTo,
    markAll,
    startPicking,
    drop: dropMark,
  } = useMarks(getRowIds);
  /** The row selected before the press that is going on moved focus. */
  const pressedFrom = useRef<FileId | null>(null);

  // Rows selected together show in the section header, and are read out.
  const showsMarks = marks.picking || marks.ids.size > 1;
  const markCount = showsMarks ? marks.ids.size : 0;
  const [announced, setAnnounced] = useState(0);
  const [notice, setNotice] = useState("");
  if (markCount !== announced) {
    setAnnounced(markCount);
    if (markCount > 0) setNotice(`${markCount} selected`);
    else if (notice === `${announced} selected`) {
      setNotice("Selection cleared");
    }
  }

  const expandAncestors = (path: { _id: FileId }[], includeLast: boolean) => {
    const ids = (includeLast ? path : path.slice(0, -1)).map(
      (segment) => segment._id,
    );
    if (ids.length > 0) {
      setExpandedSet((current) => new Set([...current, ...ids]));
    }
  };

  // Opening a file elsewhere (tabs, agent) moves the selection to it and
  // expands its ancestors.
  if (activePath !== revealedPath) {
    setRevealedPath(activePath);
    // Opened from the matches: the selection stays on it.
    if (!isFiltering) setSelectedItem(null);
    if (activePath) expandAncestors(activePath, false);
  }

  // "Reveal in explorer": expand down to the entry once its path loads.
  if (revealId && revealPath) {
    setRevealId(null);
    expandAncestors(revealPath, false);
  }

  const selected = selectedItem ?? matching?.matches[0] ?? activeFile ?? null;
  const selectedId = selected?._id ?? null;

  const setExpanded = useCallback(
    (folderId: FileId, open: boolean) => {
      if (isFiltering) return setFolderOpen(folderId, open);
      setExpandedSet((current) => {
        if (current.has(folderId) === open) return current;
        const next = new Set(current);
        if (open) next.add(folderId);
        else next.delete(folderId);
        return next;
      });
    },
    [isFiltering, setFolderOpen],
  );

  const changeFilter = (text: string) => {
    const before = filter.text.trim();
    const now = text.trim();
    if (before === now) return filter.change(text);
    if (!before) {
      beforeFilter.current = {
        item: selectedItem,
        fileId: activeTabId,
        top: scrollRef.current?.scrollTop ?? 0,
      };
    }
    if (!before || !now) clearMarks();
    if (now) {
      setSelectedItem(null);
      scrollRef.current?.scrollTo({ top: 0 });
    } else {
      // A file opened meanwhile is the selected one now.
      const was = beforeFilter.current;
      setSelectedItem(was?.fileId === activeTabId ? was.item : null);
    }
    filter.change(text);
  };

  useLayoutEffect(() => {
    if (isFiltering || !beforeFilter.current) return;
    scrollRef.current?.scrollTo({ top: beforeFilter.current.top });
    beforeFilter.current = null;
  }, [isFiltering]);

  // Renaming or deleting the last match takes its row, and focus, away. A
  // finger didn't ask for the on-screen keyboard.
  const hasNoMatches = matching?.total === 0;
  useEffect(() => {
    if (
      hasNoMatches &&
      document.activeElement === document.body &&
      window.matchMedia("(pointer: fine)").matches
    ) {
      filterRef.current?.focus();
    }
  }, [hasNoMatches]);

  const { open: showFilter } = filter;
  const openFilter = useCallback(() => {
    setTreeCollapsed(false);
    showFilter();
    // Focuses itself when it wasn't there yet.
    filterRef.current?.select();
  }, [showFilter]);

  /** Focus goes back to the tree once it shows as it was. */
  const endFilter = () => {
    changeFilter("");
    closeFilter();
    requestAnimationFrame(() => treeRef.current?.focus());
  };

  const entriesRef = useRef(filter.entries);
  const targetFolder = useCallback((item: SelectedEntry | null) => {
    if (!item) return undefined;
    return item.type === "folder" ? item._id : item.parentId;
  }, []);

  const startCreating = useCallback(
    (type: EntryType, parentId: FileId | undefined) => {
      // The new entry shows in the whole tree, whatever its name will be.
      beforeFilter.current = null;
      closeFilter();
      const folders = wayTo(entriesRef.current, parentId);
      if (folders.length > 0) {
        setExpandedSet((current) => new Set([...current, ...folders]));
      }
      setTreeCollapsed(false);
      setCreating({ type, parentId });
    },
    [closeFilter],
  );

  const selectedRef = useRef(selected);
  const creatingRef = useRef(creating);
  useEffect(() => {
    selectedRef.current = selected;
    creatingRef.current = creating;
    entriesRef.current = filter.entries;
  });

  // "New file" / "New folder", "Filter" and "Reveal" requests from the workbench.
  useEffect(() => {
    let cancelReveal: (() => void) | null = null;
    let cancelFilterFocus: (() => void) | null = null;
    const handle = () => {
      const {
        createRequest,
        revealRequest,
        filterRequest,
        clearCreateRequest,
        clearFilterRequest,
      } = useWorkbenchStore.getState();
      if (filterRequest) {
        clearFilterRequest();
        openFilter();
        cancelFilterFocus?.();
        cancelFilterFocus = selectWhenShown(() => filterRef.current);
      }
      if (createRequest) {
        clearCreateRequest();
        startCreating(createRequest.value, targetFolder(selectedRef.current));
      }
      if (revealRequest && revealRequest.nonce > lastReveal) {
        lastReveal = revealRequest.nonce;
        beforeFilter.current = null;
        closeFilter();
        setRevealId(revealRequest.value);
        setTreeCollapsed(false);
        cancelReveal?.();
        cancelReveal = focusRowWhenRendered(
          () => treeRef.current,
          revealRequest.value,
        );
      }
    };
    // Asked for while another view was in the explorer's place.
    handle();
    const unsubscribe = useWorkbenchStore.subscribe(handle);
    return () => {
      unsubscribe();
      cancelReveal?.();
      cancelFilterFocus?.();
    };
  }, [startCreating, targetFolder, closeFilter, openFilter]);

  const finishCreating = useCallback(
    (name: string | null) => {
      const pending = creatingRef.current;
      setCreating(null);
      if (!name || !pending) return;
      const args = { projectId, parentId: pending.parentId, name };
      const request =
        pending.type === "file"
          ? createFile({ ...args, content: "" }).then((id) => {
              useEditorStore
                .getState()
                .openFile(projectId, id, { pinned: true });
              // Ready to type in, unless the user moved on meanwhile.
              if (canTakeFocus()) revealInEditor(id);
            })
          : createFolder(args).then((id) => {
              setExpanded(id, true);
              if (canTakeFocus()) {
                focusRowWhenRendered(() => treeRef.current, id);
              }
            });
      request.catch((error: unknown) => {
        const problem = getMutationErrorMessage(
          error,
          `Couldn't create the ${pending.type}. Try again.`,
        );
        if (canTakeFocus()) {
          setCreating({
            parentId: pending.parentId,
            type: pending.type,
            failed: { name, problem },
          });
        } else toast.error(problem);
      });
    },
    [projectId, createFile, createFolder, setExpanded],
  );

  /** Moves all of them or none; resolves to why nothing was moved. */
  const move = useCallback(
    async (ids: readonly FileId[], parentId: FileId | undefined) => {
      try {
        if (ids.length === 1) await moveFile({ id: ids[0], parentId });
        else await moveFiles({ projectId, ids: [...ids], parentId });
      } catch (error) {
        return getMutationErrorMessage(error, "Couldn't move it there");
      }
      if (parentId) setExpanded(parentId, true);
      setSelectedItem((current) =>
        current && ids.includes(current._id)
          ? { ...current, parentId }
          : current,
      );
      clearMarks();
      setNotice(ids.length === 1 ? "Moved" : `Moved ${ids.length} items`);
      return null;
    },
    [projectId, moveFile, moveFiles, setExpanded, clearMarks],
  );

  const moveInto = useCallback(
    (ids: readonly FileId[], parentId: FileId | undefined) =>
      void move(ids, parentId).then((problem) => {
        if (problem) toast.error(problem);
      }),
    [move],
  );

  /** The selected rows on screen, top to bottom. */
  const getMarked = useCallback(() => {
    if (!treeRef.current) return [];
    const { ids } = marksRef.current;
    return rowsIn(treeRef.current)
      .filter((row) => ids.has(idOf(row)))
      .map(entryOf);
  }, [marksRef]);

  const groupOf = useCallback(
    (id: FileId) => {
      if (!marksRef.current.ids.has(id)) return null;
      const entries = getMarked();
      return entries.length > 1 ? entries : null;
    },
    [marksRef, getMarked],
  );

  const pick = useCallback(
    (event: MouseEvent, id: FileId) => {
      const apple = isApplePlatform();
      // Opens the context menu there; some browsers send a click as well.
      if (apple && event.ctrlKey) return true;
      if (event.shiftKey) extendMarksTo(id, pressedFrom.current);
      else if (apple ? event.metaKey : event.ctrlKey) {
        toggleMark(id, pressedFrom.current);
      } else if (marksRef.current.picking) toggleMark(id, null);
      else {
        clearMarks();
        return false;
      }
      return true;
    },
    [marksRef, extendMarksTo, toggleMark, clearMarks],
  );

  const removeEntries = useCallback(
    (picked: readonly TreeEntry[]) => {
      const entries = topmost(picked);
      if (entries.length === 0) return;
      const tree = treeRef.current;
      // The keyboard goes on from the row next to the ones that go away.
      if (tree?.contains(document.activeElement)) {
        const next = rowAfterDelete(
          rowsIn(tree).map(entryOf),
          selectedId,
          entries,
        );
        if (next) focusRowWhenRendered(() => treeRef.current, next._id);
      }
      clearMarks();
      void deleteEntries(entries);
    },
    [selectedId, clearMarks, deleteEntries],
  );
  const requestMove = useCallback((entries: readonly TreeEntry[]) => {
    if (entries.length > 0) setToMove(topmost(entries));
  }, []);

  const uploadInto = useCallback(
    (source: DataTransfer | FileList, parentId: FileId | undefined) => {
      if (parentId) setExpanded(parentId, true);
      void upload(source, parentId);
    },
    [upload, setExpanded],
  );

  const actions = useMemo<ExplorerActions>(
    () => ({
      projectId,
      canEdit,
      setExpanded,
      select: setSelectedItem,
      openFile: (fileId, pinned) => {
        // The active file too: the preview, or on phones the tree, covers it.
        showMainView(isDesktopViewport(), "code");
        useEditorStore.getState().openFile(projectId, fileId, { pinned });
      },
      setRenamingId,
      startCreating,
      finishCreating,
      removeEntries,
      requestMove,
      addToAgent: (entries) => void addToAgent(entries),
      moveInto,
      pick,
      groupOf,
      getMarks: () => marksRef.current,
      startPicking,
      clearMarks,
      dropMark,
      uploadInto,
    }),
    [
      projectId,
      canEdit,
      setExpanded,
      startCreating,
      finishCreating,
      removeEntries,
      requestMove,
      addToAgent,
      moveInto,
      pick,
      groupOf,
      marksRef,
      startPicking,
      clearMarks,
      dropMark,
      uploadInto,
    ],
  );

  /** From the field: over the matches in folders that are open. */
  const stepMatch = (step: 1 | -1) => {
    const tree = treeRef.current;
    if (!tree || !matching) return;
    const rows = new Map(rowsIn(tree).map((row) => [idOf(row), row]));
    const next = nextMatch(
      matching.matches.filter(({ _id }) => rows.has(_id)),
      selectedId,
      step,
    );
    if (!next) return;
    if (!marksRef.current.picking) clearMarks();
    setSelectedItem(next);
    rows.get(next._id)?.scrollIntoView({ block: "nearest" });
  };

  const openMatch = () => {
    // Typed faster than the rows could follow: what is typed counts.
    const target = filter.isStale
      ? filterTree(filter.entries, filter.text.trim()).matches[0]
      : matching?.matches.length
        ? selected
        : null;
    if (!target) return;
    if (target.type === "folder") {
      setFolderOpen(target._id, !filter.expanded.has(target._id));
    } else actions.openFile(target._id, true);
  };

  const changedFolders = useMemo(() => foldersOf(changedPaths), [changedPaths]);

  const peopleByFile = useMemo(() => {
    const names = new Map<FileId, string>();
    for (const { fileId, name } of present) {
      if (!fileId) continue;
      const others = names.get(fileId);
      names.set(fileId, others ? `${others}, ${name}` : name);
    }
    return names;
  }, [present]);

  const state = useMemo<ExplorerState>(
    () => ({
      expanded,
      selectedId,
      marked: marks.ids,
      activeFileId: activeTabId,
      // The name field is in the tree that shows.
      renamingId: isFiltering ? null : renamingId,
      creating,
      changedPaths,
      changedFolders,
      peopleByFile,
      filter: null,
    }),
    [
      expanded,
      isFiltering,
      selectedId,
      marks.ids,
      activeTabId,
      renamingId,
      creating,
      changedPaths,
      changedFolders,
      peopleByFile,
    ],
  );

  const filterState = useMemo<ExplorerState>(
    () => ({
      ...state,
      expanded: filter.expanded,
      renamingId,
      creating: null,
      filter: matching,
    }),
    [state, filter.expanded, renamingId, matching],
  );

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const tree = treeRef.current;
    if (tree && event.key === "Tab" && event.shiftKey) {
      // Step over the tree itself, which would send focus straight back.
      tree.tabIndex = -1;
      window.setTimeout(() => (tree.tabIndex = 0));
      return;
    }
    if (tree && matchesCommand(event.nativeEvent, "explorer.filter")) {
      event.preventDefault();
      openFilter();
      return;
    }
    const row = (event.target as HTMLElement).closest<HTMLElement>(
      '[role="treeitem"]',
    );
    if (!tree || !row) return;

    const rows = rowsIn(tree);
    const index = rows.indexOf(row);
    const id = row.dataset.id as FileId;
    const toggleId = (row.dataset.toggleId ?? id) as FileId;
    const isFolder = row.dataset.type === "folder";
    const isOpen = row.dataset.open === "true";
    const { ids: marked, picking } = marksRef.current;
    const mod = isApplePlatform() ? event.metaKey : event.ctrlKey;
    const focusRow = (target: HTMLElement | undefined) => {
      if (!target) return;
      if (!mod && !picking) clearMarks();
      target.focus();
    };
    /** Shift extends the selection, ⌘ / Ctrl leaves it as it is. */
    const goTo = (target: HTMLElement | undefined) => {
      if (!target || !event.shiftKey) return focusRow(target);
      if (isPickable(target)) extendMarksTo(idOf(target), id);
      target.focus();
    };
    /** The focused row, with the others when it is one of several selected. */
    const acted = () => groupOf(id) ?? [entryOf(row)];

    if (canEdit && matchesCommand(event.nativeEvent, "explorer.moveTo")) {
      event.preventDefault();
      requestMove(acted());
      return;
    }
    if (
      canEdit &&
      aiFeatures &&
      matchesCommand(event.nativeEvent, "explorer.addToAgent")
    ) {
      event.preventDefault();
      void addToAgent(acted());
      return;
    }
    if (mod && !event.shiftKey && !event.altKey && event.key === "a") {
      event.preventDefault();
      markAll(id);
      return;
    }

    switch (event.key) {
      case "ArrowDown":
        goTo(rows[index + 1]);
        break;
      case "ArrowUp":
        goTo(rows[index - 1]);
        break;
      case "Home":
        goTo(rows[0]);
        break;
      case "End":
        goTo(rows[rows.length - 1]);
        break;
      case " ":
        if (isPickable(row)) toggleMark(id, null);
        break;
      case "Escape":
        if (marked.size > 0) clearMarks();
        else if (isFiltering) endFilter();
        else return;
        break;
      case "ArrowRight":
        if (isFolder && !isOpen) setExpanded(toggleId, true);
        else if (isFolder) focusRow(rows[index + 1]);
        break;
      case "ArrowLeft":
        if (isFolder && isOpen) setExpanded(toggleId, false);
        else
          focusRow(
            rows.find(
              (candidate) => candidate.dataset.id === row.dataset.parentId,
            ),
          );
        break;
      case "Enter":
        if (isFolder) setExpanded(toggleId, !isOpen);
        else actions.openFile(id, true);
        break;
      case "F2":
        if (canEdit) setRenamingId(id);
        break;
      case "Delete":
      case "Backspace":
        if (event.key === "Backspace" && !(event.metaKey || event.ctrlKey))
          return;
        // Act on the focused row, never on a selection it isn't part of.
        if (canEdit) removeEntries(acted());
        break;
      default:
        return;
    }
    event.preventDefault();
  };

  // The selected row is the tree's Tab stop, but it may not be drawn: in a
  // closed folder, or deleted. The tree itself then takes focus and passes it
  // on, so the keyboard can always get in.
  const handleTreeFocus = (event: FocusEvent<HTMLDivElement>) => {
    const tree = event.currentTarget;
    if (event.target !== tree) return;
    const rows = rowsIn(tree);
    const row =
      rows.find((candidate) => candidate.dataset.id === selectedId) ?? rows[0];
    row?.focus();
  };

  /** From the header: its buttons go away, so focus goes back to the tree. */
  const leaveMarks = () => {
    clearMarks();
    treeRef.current?.focus();
  };

  const treeProps = {
    role: "tree",
    "aria-multiselectable": true,
    tabIndex: 0,
    onFocus: handleTreeFocus,
    onMouseDownCapture: () => {
      pressedFrom.current = selectedId;
    },
    onKeyDown: handleKeyDown,
    className: "pb-1 outline-none",
  } as const;

  const isEmpty =
    rootFiles !== undefined && rootFiles.length === 0 && !creating;

  const viewActions = (
    <>
      <IconButton
        label="Filter files"
        shortcut={filterShortcut}
        pressed={filter.isOpen}
        disabled={isEmpty}
        className="size-6"
        onClick={filter.isOpen ? endFilter : openFilter}
      >
        <ListFilterIcon />
      </IconButton>
      <IconButton
        label="Collapse folders"
        className="size-6"
        onClick={() =>
          isFiltering ? filter.closeFolders() : setExpandedSet(new Set())
        }
      >
        <ListCollapseIcon />
      </IconButton>
    </>
  );

  return (
    <ExplorerActionsContext.Provider value={actions}>
      <ExplorerStateContext.Provider value={state}>
        <section
          aria-label="Explorer"
          className="bg-sidebar flex size-full flex-col"
        >
          <header className="flex h-9 shrink-0 items-center px-4 pointer-coarse:h-10 pointer-coarse:pr-1">
            <h2 className="label-micro flex-1">Explorer</h2>
            {/* Bigger under a finger, they would leave the project's name no room. */}
            <span className="hidden items-center pointer-coarse:flex">
              {viewActions}
            </span>
          </header>
          <OpenEditors projectId={projectId} />
          <BranchExplorerSection projectId={projectId} />
          <div className="group/section flex h-7 shrink-0 items-center gap-0.5 border-t pr-1 pointer-coarse:h-10">
            {showsMarks ? (
              <MarksBar
                count={marks.ids.size}
                onAdd={
                  canEdit && aiFeatures
                    ? () => void addToAgent(getMarked())
                    : undefined
                }
                onMove={canEdit ? () => requestMove(getMarked()) : undefined}
                onDelete={
                  canEdit ? () => removeEntries(getMarked()) : undefined
                }
                onClear={leaveMarks}
              />
            ) : (
              <>
                <button
                  type="button"
                  aria-expanded={!treeCollapsed}
                  aria-controls="explorer-tree"
                  onClick={() => setTreeCollapsed(!treeCollapsed)}
                  className="flex h-full min-w-0 flex-1 items-center gap-1 pl-4 outline-none focus-visible:outline-2 focus-visible:-outline-offset-2"
                >
                  <ChevronRightIcon
                    aria-hidden
                    className={cn(
                      "text-muted-foreground size-3.5 shrink-0",
                      !treeCollapsed && "rotate-90",
                    )}
                  />
                  <span
                    className={cn(
                      "label-micro text-foreground/85 truncate",
                      // Until the buttons beside it show, it has their room.
                      canEdit
                        ? "pointer-fine:group-[:not(:hover,:focus-within)]/section:-mr-30"
                        : "pointer-fine:group-[:not(:hover,:focus-within)]/section:-mr-12",
                    )}
                    title={project?.name}
                  >
                    {project?.name ?? "Files"}
                  </span>
                </button>
                <div className="section-actions flex items-center">
                  {canEdit && (
                    <>
                      <IconButton
                        label="New file"
                        className="size-6"
                        onClick={() =>
                          startCreating("file", targetFolder(selected))
                        }
                      >
                        <FilePlusIcon />
                      </IconButton>
                      <IconButton
                        label="New folder"
                        className="size-6"
                        onClick={() =>
                          startCreating("folder", targetFolder(selected))
                        }
                      >
                        <FolderPlusIcon />
                      </IconButton>
                      <IconButton
                        label="Upload files"
                        className="size-6"
                        onClick={() => uploadInputRef.current?.click()}
                      >
                        <UploadIcon />
                      </IconButton>
                    </>
                  )}
                  <span className="contents pointer-coarse:hidden">
                    {viewActions}
                  </span>
                </div>
              </>
            )}
            <input
              ref={uploadInputRef}
              type="file"
              multiple
              hidden
              onChange={(event) => {
                const { files } = event.currentTarget;
                if (files?.length) uploadInto(files, targetFolder(selected));
                event.currentTarget.value = "";
              }}
            />
          </div>
          <p role="status" className="sr-only">
            {notice}
          </p>
          {filter.isOpen && !treeCollapsed && !isEmpty && (
            <FilterBar
              inputRef={filterRef}
              text={filter.text}
              onChange={changeFilter}
              total={matching && matching.total}
              isLoading={!filter.isComplete}
              treeId="explorer-matches"
              activeRowId={
                selected && matching?.matches.length
                  ? filterRowId(selected._id)
                  : undefined
              }
              onStep={stepMatch}
              onOpen={openMatch}
              onClose={endFilter}
            />
          )}
          {!treeCollapsed && (
            <RootDropZone scrollRef={scrollRef}>
              {isEmpty ? (
                <EmptyState
                  size="inline"
                  className="px-4 py-3"
                  action={
                    canEdit && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => startCreating("file", undefined)}
                      >
                        <FilePlusIcon />
                        New file
                      </Button>
                    )
                  }
                >
                  {!canEdit
                    ? "No files yet."
                    : aiFeatures
                      ? "No files yet. Drop some here or ask the agent."
                      : "No files yet. Drop some here."}
                </EmptyState>
              ) : (
                <>
                  {matching && (
                    <ExplorerStateContext.Provider value={filterState}>
                      <FilterNotes
                        filter={matching}
                        query={filter.text.trim()}
                        isLoading={!filter.isComplete}
                        onClear={() => {
                          changeFilter("");
                          filterRef.current?.focus();
                        }}
                      >
                        <div
                          {...treeProps}
                          ref={treeRef}
                          id="explorer-matches"
                          aria-label="Matching files"
                        >
                          <TreeChildren
                            parentId={undefined}
                            level={0}
                            parentPath=""
                          />
                        </div>
                      </FilterNotes>
                    </ExplorerStateContext.Provider>
                  )}
                  {/* Only hidden while filtering, so it is there again as it
                      was, without loading its folders another time. */}
                  <div
                    {...treeProps}
                    ref={isFiltering ? undefined : treeRef}
                    id="explorer-tree"
                    aria-label="Project files"
                    hidden={isFiltering}
                  >
                    <TreeChildren
                      parentId={undefined}
                      level={0}
                      parentPath=""
                    />
                  </div>
                </>
              )}
            </RootDropZone>
          )}
        </section>
        <MoveDialog
          projectId={projectId}
          items={toMove}
          onMove={(entries, parentId) =>
            move(
              entries.map((entry) => entry._id),
              parentId,
            )
          }
          onClose={() => setToMove(null)}
          onClosed={() => {
            if (selectedId)
              focusRowWhenRendered(() => treeRef.current, selectedId);
          }}
        />
      </ExplorerStateContext.Provider>
    </ExplorerActionsContext.Provider>
  );
};
