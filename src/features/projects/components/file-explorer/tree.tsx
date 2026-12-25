"use client";

import { ChevronRightIcon } from "lucide-react";
import {
  Fragment,
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type MouseEvent,
} from "react";
import { useConvex } from "convex/react";
import { toast } from "sonner";

import { FileTypeIcon, FolderTypeIcon } from "@/components/file-type-icon";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { useSaveState } from "@/features/editor/hooks/use-editor";
import { useAiFeatures } from "@/features/editor/store/use-editor-preferences";
import {
  askForTests,
  canWriteTestsFor,
} from "@/features/test-runner/lib/write-tests";
import { useShortcutText } from "@/features/workbench/components/keybinding-kbd";
import { cn } from "@/lib/utils";
import { PersonAvatar } from "@/features/members/components/person-avatar";

import type { Id } from "../../../../../convex/_generated/dataModel";
import { useFolderContents, useRenameFile } from "../../hooks/use-files";
import { filterRowId, getRowPadding, TREE_DRAG_TYPE } from "./constants";
import { endDrag, getDragged, startDrag } from "./drag";
import { getMutationErrorMessage } from "./errors";
import type { TreeItem } from "./filter";
import { IndentGuides } from "./indent-guides";
import {
  useExplorerActions,
  useExplorerState,
  type ExplorerState,
} from "./explorer-context";
import { LoadingRow } from "./loading-row";
import { canTakeFocus, NameInput, type FailedName } from "./name-input";
import { canDropAll, toDragged, topmost, type TreeEntry } from "./selection";

/** Hovering a collapsed folder this long while dragging opens it. */
const DRAG_EXPAND_DELAY_MS = 600;

const acceptsDrop = (event: DragEvent) =>
  event.dataTransfer.types.includes(TREE_DRAG_TYPE) ||
  event.dataTransfer.types.includes("Files");

/**
 * Drag-and-drop handlers that target `parentId` (a folder, or the root).
 * `onLinger` runs once the drag has hovered for a moment (to open folders).
 */
export const useDropTarget = (
  parentId: Id<"files"> | undefined,
  parentPath: string,
  onLinger?: () => void,
) => {
  const { canEdit, moveInto, uploadInto } = useExplorerActions();
  const [isOver, setIsOver] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  const leave = () => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    setIsOver(false);
  };

  useEffect(() => () => window.clearTimeout(timer.current), []);

  return {
    isOver,
    handlers: {
      "data-drop-target": "",
      // A folder inside this one is under the pointer now: that one shows it.
      onDragOverCapture: (event: DragEvent) => {
        const { target, currentTarget } = event;
        if (!(target instanceof Element)) return;
        if (target.closest("[data-drop-target]") !== currentTarget) leave();
      },
      onDragOver: (event: DragEvent) => {
        if (!canEdit || !acceptsDrop(event)) return;
        const dragged = getDragged();
        if (dragged && !canDropAll(dragged, parentId, parentPath)) {
          // Onto itself, its own subtree or where it already is: no drop.
          event.stopPropagation();
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        event.dataTransfer.dropEffect = event.dataTransfer.types.includes(
          TREE_DRAG_TYPE,
        )
          ? "move"
          : "copy";
        setIsOver(true);
        if (onLinger && timer.current === undefined) {
          timer.current = window.setTimeout(onLinger, DRAG_EXPAND_DELAY_MS);
        }
      },
      onDragLeave: (event: DragEvent) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          leave();
        }
      },
      onDrop: (event: DragEvent) => {
        if (!canEdit || !acceptsDrop(event)) return;
        event.preventDefault();
        event.stopPropagation();
        leave();
        const draggedIds = event.dataTransfer.getData(TREE_DRAG_TYPE);
        const dragged = getDragged();
        // The source row may unmount before its dragend fires.
        endDrag();
        if (draggedIds) {
          if (!dragged || canDropAll(dragged, parentId, parentPath)) {
            moveInto(draggedIds.split(",") as Id<"files">[], parentId);
          }
        } else uploadInto(event.dataTransfer, parentId);
      },
    },
  };
};

const copyPath = (path: string) =>
  navigator.clipboard.writeText(path).then(
    () => toast.success("Path copied"),
    () => toast.error("Couldn't copy the path"),
  );

const copyPaths = (entries: readonly TreeEntry[]) =>
  navigator.clipboard
    .writeText(entries.map(({ path }) => path).join("\n"))
    .then(
      () => toast.success(`${entries.length} paths copied`),
      () => toast.error("Couldn't copy the paths"),
    );

/** Shows how many rows are being dragged instead of the one under the pointer. */
const showDragCount = (dataTransfer: DataTransfer, count: number) => {
  const badge = document.createElement("div");
  badge.textContent = `${count} items`;
  badge.className =
    "bg-popover text-popover-foreground fixed -top-20 left-0 rounded-md border px-2 py-1 text-[13px]";
  document.body.append(badge);
  dataTransfer.setDragImage(badge, 0, 0);
  // The browser has taken its picture by then.
  window.setTimeout(() => badge.remove());
};

/** How far around the chevron a press still counts as on it. */
const CHEVRON_SLACK = 6;

const isOnChevron = (event: MouseEvent<HTMLElement>) => {
  const chevron = event.currentTarget.querySelector("[data-chevron]");
  // Presses from assistive tech may have no position: those pick the row.
  if (!chevron || event.clientX <= 0) return false;
  return event.clientX <= chevron.getBoundingClientRect().right + CHEVRON_SLACK;
};

interface TreeRowProps {
  item: TreeItem;
  /** Single-child folders folded into this row ("src/app"). */
  prefix: readonly TreeItem[];
  level: number;
  path: string;
  isOpen: boolean;
  isSelected: boolean;
  isActive: boolean;
  isTabbable: boolean;
  isChanged: boolean;
  hasChangesInside: boolean;
  /** Others who have the file open, by name. */
  people?: string;
  /** The tree shows only what matches a name. */
  isFiltering: boolean;
  /** The part of the name that matches, as [start, end). */
  match?: readonly [number, number];
}

/** A name with the part the filter found emphasised. */
const MatchedName = ({
  name,
  match: [start, end],
}: {
  name: string;
  match: readonly [number, number];
}) => (
  <>
    {name.slice(0, start)}
    <mark className="text-foreground bg-transparent font-semibold underline underline-offset-2">
      {name.slice(start, end)}
    </mark>
    {name.slice(end)}
  </>
);

const TreeRow = memo(function TreeRow({
  item,
  prefix,
  level,
  path,
  isOpen,
  isSelected,
  isActive,
  isTabbable,
  isChanged,
  hasChangesInside,
  people,
  isFiltering,
  match,
}: TreeRowProps) {
  const convex = useConvex();
  const {
    projectId,
    select,
    openFile,
    setExpanded,
    setRenamingId,
    startCreating,
    removeEntries,
    requestMove,
    addToAgent,
    pick,
    groupOf,
    getMarks,
    startPicking,
    clearMarks,
    dropMark,
    canEdit,
  } = useExplorerActions();
  const saveState = useSaveState(item.type === "file" ? item._id : null);
  const aiFeatures = useAiFeatures();
  const moveShortcut = useShortcutText("explorer.moveTo");
  const addShortcut = useShortcutText("explorer.addToAgent");
  const [dragging, setDragging] = useState(false);
  /** The rows the open menu acts on together, and whether rows are picked. */
  const [menu, setMenu] = useState<{
    group: TreeEntry[] | null;
    picked: boolean;
  }>({ group: null, picked: false });
  const actionRan = useRef(false);
  const act = (run: () => void) => {
    actionRan.current = true;
    run();
  };
  const { group } = menu;
  const isFolder = item.type === "folder";
  // While filtering, a folder also stands for files that don't show, which
  // an action on several rows must never touch.
  const isPickable = !(isFiltering && isFolder);
  const toggleId = prefix[0]?._id ?? item._id;
  const createIn = isFolder ? item._id : item.parentId;
  const isDirty = saveState === "dirty" || saveState === "saving";

  const entry: TreeEntry = {
    _id: item._id,
    type: item.type,
    parentId: item.parentId,
    name: item.name,
    path,
    binary: item.isBinary ?? Boolean(item.storageId),
  };

  useEffect(() => () => dropMark(item._id), [dropMark, item._id]);

  const handleClick = (event: MouseEvent<HTMLElement>) => {
    if (getMarks().picking && isFolder && (!isPickable || isOnChevron(event))) {
      setExpanded(toggleId, !isOpen);
      return;
    }
    if (!isPickable && (event.shiftKey || event.metaKey || event.ctrlKey)) {
      return;
    }
    if (pick(event, item._id)) return;
    select(item);
    if (isFolder) setExpanded(toggleId, !isOpen);
    else openFile(item._id);
  };

  const handleDoubleClick = (event: MouseEvent<HTMLElement>) => {
    const { shiftKey, metaKey, ctrlKey } = event;
    if (isFolder || shiftKey || metaKey || ctrlKey || getMarks().picking)
      return;
    openFile(item._id, true);
  };

  const handleMenuOpen = (open: boolean) => {
    // The menu keeps what it was opened with while it fades out.
    if (!open) return;
    const { ids, picking } = getMarks();
    const isMarked = ids.has(item._id);
    if (!isMarked && !picking) clearMarks();
    setMenu({ group: groupOf(item._id), picked: picking && isMarked });
  };

  const handleSelect = () => {
    if (menu.picked) clearMarks();
    else startPicking(item._id);
  };

  return (
    <ContextMenu onOpenChange={handleMenuOpen}>
      <ContextMenuTrigger asChild>
        <div
          id={isFiltering ? filterRowId(item._id) : undefined}
          role="treeitem"
          aria-level={level + 1}
          aria-selected={isSelected}
          aria-expanded={isFolder ? isOpen : undefined}
          aria-current={isActive ? "page" : undefined}
          aria-label={
            prefix.length > 0
              ? [...prefix, item].map((entry) => entry.name).join("/")
              : undefined
          }
          tabIndex={isTabbable ? 0 : -1}
          data-id={item._id}
          data-toggle-id={toggleId}
          data-type={item.type}
          data-name={item.name}
          data-path={path}
          data-folder-id={item.parentId ?? ""}
          data-binary={entry.binary}
          data-parent-id={(prefix[0] ?? item).parentId ?? ""}
          data-open={isOpen}
          data-pickable={isPickable}
          draggable={canEdit}
          onDragStart={(event) => {
            const dragged = topmost(groupOf(item._id) ?? [entry]);
            event.dataTransfer.setData(
              TREE_DRAG_TYPE,
              dragged.map(({ _id }) => _id).join(","),
            );
            event.dataTransfer.effectAllowed = "move";
            startDrag(dragged.map(toDragged));
            if (dragged.length > 1) {
              showDragCount(event.dataTransfer, dragged.length);
            }
            setDragging(true);
          }}
          onDragEnd={() => {
            endDrag();
            setDragging(false);
          }}
          onClick={handleClick}
          onDoubleClick={handleDoubleClick}
          onFocus={() => select(item)}
          className={cn(
            "tree-row group/row relative flex h-(--tree-row) cursor-pointer items-center gap-1 pr-4 text-[13px] outline-none select-none focus-visible:outline-2 focus-visible:-outline-offset-2",
            isFolder && isOpen && "tree-row-sticky",
            isSelected && "tree-row-selected",
            isActive ? "text-foreground" : "text-foreground/85",
            dragging && "opacity-50",
          )}
          style={{
            paddingLeft: getRowPadding(level, !isFolder),
            ...(isFolder && isOpen
              ? { top: `calc(${level} * var(--tree-row))`, zIndex: 30 - level }
              : {}),
          }}
        >
          <IndentGuides level={level} />
          {isFolder && (
            <ChevronRightIcon
              aria-hidden
              data-chevron
              className={cn(
                "text-muted-foreground size-3.5 shrink-0",
                isOpen && "rotate-90",
              )}
            />
          )}
          {isFolder ? (
            <FolderTypeIcon
              folderName={item.name}
              className="size-4 shrink-0"
            />
          ) : (
            <FileTypeIcon fileName={item.name} className="size-4 shrink-0" />
          )}
          <span className="min-w-0 flex-1 truncate">
            {prefix.map((entry) => (
              <Fragment key={entry._id}>
                {entry.name}
                <span className="text-muted-foreground px-px">/</span>
              </Fragment>
            ))}
            {match ? <MatchedName name={item.name} match={match} /> : item.name}
          </span>
          {people && (
            <span role="img" aria-label={`Open by ${people}`} title={people}>
              <PersonAvatar
                name={people}
                className="size-4 [&_[data-slot=avatar-fallback]]:text-[7px]"
              />
            </span>
          )}
          {isDirty && (
            <span
              aria-label="Unsaved changes"
              role="img"
              className="bg-foreground/70 size-1.5 shrink-0 rounded-full"
            />
          )}
          {isChanged && (
            <span
              aria-label="Changed by the agent"
              role="img"
              title="Changed in the latest agent run"
              className="bg-ai size-1.5 shrink-0 rounded-full"
            />
          )}
          {isFolder && !isOpen && hasChangesInside && (
            <span
              aria-label="Contains agent changes"
              role="img"
              title="Contains files changed in the latest agent run"
              className="border-ai size-1.5 shrink-0 rounded-full border"
            />
          )}
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent
        className="w-56"
        onCloseAutoFocus={(event) => {
          // After an action (rename, new file…) the field it opens takes
          // focus; after Escape focus goes back to the row.
          if (actionRan.current) event.preventDefault();
          actionRan.current = false;
        }}
      >
        {group ? (
          <>
            {canEdit && aiFeatures && (
              <ContextMenuItem onSelect={() => act(() => addToAgent(group))}>
                Add to agent context
                {addShortcut && (
                  <ContextMenuShortcut>{addShortcut}</ContextMenuShortcut>
                )}
              </ContextMenuItem>
            )}
            <ContextMenuItem onSelect={() => void copyPaths(group)}>
              Copy paths
            </ContextMenuItem>
            <ContextMenuItem onSelect={clearMarks}>
              Clear selection
              <ContextMenuShortcut>Esc</ContextMenuShortcut>
            </ContextMenuItem>
            {canEdit && (
              <>
                <ContextMenuSeparator />
                <ContextMenuItem onSelect={() => act(() => requestMove(group))}>
                  Move to…
                  {moveShortcut && (
                    <ContextMenuShortcut>{moveShortcut}</ContextMenuShortcut>
                  )}
                </ContextMenuItem>
                <ContextMenuItem
                  variant="destructive"
                  onSelect={() => act(() => removeEntries(group))}
                >
                  Delete
                  <ContextMenuShortcut>Del</ContextMenuShortcut>
                </ContextMenuItem>
              </>
            )}
          </>
        ) : (
          <>
            {canEdit && (
              <>
                <ContextMenuItem
                  onSelect={() => act(() => startCreating("file", createIn))}
                >
                  New file…
                </ContextMenuItem>
                <ContextMenuItem
                  onSelect={() => act(() => startCreating("folder", createIn))}
                >
                  New folder…
                </ContextMenuItem>
                <ContextMenuSeparator />
              </>
            )}
            {!isFolder && (
              <ContextMenuItem
                onSelect={() => act(() => openFile(item._id, true))}
              >
                Open
                <ContextMenuShortcut>↵</ContextMenuShortcut>
              </ContextMenuItem>
            )}
            {aiFeatures && canEdit && (
              <ContextMenuItem onSelect={() => act(() => addToAgent([entry]))}>
                Add to agent context
                {addShortcut && (
                  <ContextMenuShortcut>{addShortcut}</ContextMenuShortcut>
                )}
              </ContextMenuItem>
            )}
            {!isFolder && aiFeatures && canEdit && canWriteTestsFor(path) && (
              <ContextMenuItem
                onSelect={() =>
                  act(() => void askForTests(convex, projectId, item._id))
                }
              >
                Write tests for this file
              </ContextMenuItem>
            )}
            {(!isFolder || (aiFeatures && canEdit)) && <ContextMenuSeparator />}
            {/* Closing the menu puts focus back on the row. */}
            {isPickable && (
              <ContextMenuItem onSelect={handleSelect}>
                {menu.picked ? "Clear selection" : "Select"}
              </ContextMenuItem>
            )}
            <ContextMenuItem onSelect={() => void copyPath(path)}>
              Copy path
            </ContextMenuItem>
            <ContextMenuItem onSelect={() => void copyPath(item.name)}>
              Copy name
            </ContextMenuItem>
            {canEdit && (
              <>
                <ContextMenuSeparator />
                <ContextMenuItem
                  onSelect={() => act(() => setRenamingId(item._id))}
                >
                  Rename…
                  <ContextMenuShortcut>F2</ContextMenuShortcut>
                </ContextMenuItem>
                <ContextMenuItem
                  onSelect={() => act(() => requestMove([entry]))}
                >
                  Move to…
                  {moveShortcut && (
                    <ContextMenuShortcut>{moveShortcut}</ContextMenuShortcut>
                  )}
                </ContextMenuItem>
                <ContextMenuItem
                  variant="destructive"
                  onSelect={() => act(() => removeEntries([entry]))}
                >
                  Delete
                  <ContextMenuShortcut>Del</ContextMenuShortcut>
                </ContextMenuItem>
              </>
            )}
          </>
        )}
      </ContextMenuContent>
    </ContextMenu>
  );
});

/** What of the tree's state a row shows. */
const rowState = (
  {
    marked,
    selectedId,
    activeFileId,
    changedPaths,
    changedFolders,
    peopleByFile,
    filter,
  }: ExplorerState,
  { _id }: TreeItem,
  path: string,
  isFirst: boolean,
) => ({
  isSelected: marked.size > 0 ? marked.has(_id) : selectedId === _id,
  isActive: activeFileId === _id,
  isTabbable: selectedId === _id || (selectedId === null && isFirst),
  isChanged: changedPaths.has(path),
  hasChangesInside: changedFolders.has(path),
  people: peopleByFile.get(_id),
  isFiltering: filter !== null,
  match: filter?.ranges.get(_id),
});

interface TreeNodeProps {
  item: TreeItem;
  level: number;
  parentPath: string;
  isFirst: boolean;
  /** Every name in the parent folder (this item's own included). */
  siblingNames: readonly string[];
  /** Ancestors compacted into this row; set only for open single-child chains. */
  prefix?: readonly TreeItem[];
}

const NO_PREFIX: readonly TreeItem[] = [];
const NO_NAMES: readonly string[] = [];

export const TreeNode = memo(function TreeNode({
  item,
  level,
  parentPath,
  isFirst,
  siblingNames,
  prefix = NO_PREFIX,
}: TreeNodeProps) {
  const { projectId, setExpanded, setRenamingId } = useExplorerActions();
  const state = useExplorerState();
  const { expanded, renamingId, creating, filter } = state;
  const renameFile = useRenameFile();
  const [failedName, setFailedName] = useState<FailedName | null>(null);
  const isFolder = item.type === "folder";
  const isOpen = isFolder && (prefix.length > 0 || expanded.has(item._id));
  const path = parentPath ? `${parentPath}/${item.name}` : item.name;
  const toggleId = prefix[0]?._id ?? item._id;
  const isRenaming = renamingId === item._id;

  const contents = useFolderContents({
    projectId,
    parentId: item._id,
    enabled: isOpen && !filter,
  });
  const [onlyChild] = contents ?? [];
  const compact =
    !filter &&
    contents?.length === 1 &&
    onlyChild.type === "folder" &&
    !isRenaming &&
    renamingId !== onlyChild._id &&
    creating?.parentId !== item._id;

  const { isOver, handlers } = useDropTarget(
    isFolder ? item._id : undefined,
    path,
    isFolder && !isOpen ? () => setExpanded(toggleId, true) : undefined,
  );

  const chain = useMemo(() => [...prefix, item], [prefix, item]);

  // Open for itself too: once a file beside it splits the chain into rows, the
  // folder still shows what is in it.
  const chainedId = compact ? onlyChild._id : null;
  useEffect(() => {
    if (chainedId) setExpanded(chainedId, true);
  }, [chainedId, setExpanded]);

  if (compact) {
    return (
      <TreeNode
        item={onlyChild}
        level={level}
        parentPath={path}
        isFirst={isFirst}
        siblingNames={NO_NAMES}
        prefix={chain}
      />
    );
  }

  const handleRename = (name: string | null) => {
    setRenamingId(null);
    setFailedName(null);
    if (!name) return;
    renameFile({ id: item._id, newName: name }).catch((error: unknown) => {
      const problem = getMutationErrorMessage(
        error,
        "Couldn't rename. Try again.",
      );
      if (canTakeFocus()) {
        setFailedName({ name, problem });
        setRenamingId(item._id);
      } else toast.error(problem);
    });
  };

  const row = isRenaming ? (
    <NameInput
      type={item.type}
      level={level}
      defaultValue={item.name}
      isOpen={isOpen}
      failed={failedName}
      takenNames={(filter?.namesIn(item.parentId) ?? siblingNames).filter(
        (name) => name !== item.name,
      )}
      onDone={handleRename}
    />
  ) : (
    <TreeRow
      item={item}
      prefix={prefix}
      level={level}
      path={path}
      isOpen={isOpen}
      {...rowState(state, item, path, isFirst)}
    />
  );

  if (!isFolder) return row;

  return (
    <div
      role="none"
      {...handlers}
      className={cn("tree-folder", isOver && "tree-folder-drop")}
    >
      {row}
      {isOpen && (
        <TreeChildren parentId={item._id} level={level + 1} parentPath={path} />
      )}
    </div>
  );
});

interface TreeChildrenProps {
  parentId: Id<"files"> | undefined;
  level: number;
  parentPath: string;
}

export const TreeChildren = ({
  parentId,
  level,
  parentPath,
}: TreeChildrenProps) => {
  const { projectId, finishCreating } = useExplorerActions();
  const state = useExplorerState();
  const { creating, filter, renamingId } = state;
  // A folder with no match inside shows all it has once it is opened.
  const matching = filter?.children.get(parentId);
  // Same query as the parent node's (Convex shares the subscription).
  const contents = useFolderContents({
    projectId,
    parentId,
    enabled: !matching,
  });
  const children: readonly TreeItem[] | undefined = matching ?? contents;
  const isCreatingHere = creating !== null && creating.parentId === parentId;
  const names = useMemo(
    () => children?.map((child) => child.name) ?? NO_NAMES,
    [children],
  );

  return (
    <div role={level === 0 ? "none" : "group"}>
      {isCreatingHere && (
        <NameInput
          type={creating.type}
          level={level}
          failed={creating.failed}
          takenNames={names}
          onDone={finishCreating}
        />
      )}
      {children === undefined && (
        <LoadingRow level={level} rows={level === 0 ? 6 : 1} />
      )}
      {children?.map((child, index) => {
        const isFirst = level === 0 && index === 0;
        // A file is only its row. Without a node of its own, a tree of 1,000
        // files compares their props as the selection moves, and runs none.
        if (child.type === "file" && renamingId !== child._id) {
          const path = parentPath ? `${parentPath}/${child.name}` : child.name;
          return (
            <TreeRow
              key={child._id}
              item={child}
              prefix={NO_PREFIX}
              level={level}
              path={path}
              isOpen={false}
              {...rowState(state, child, path, isFirst)}
            />
          );
        }
        return (
          <TreeNode
            key={child._id}
            item={child}
            level={level}
            parentPath={parentPath}
            isFirst={isFirst}
            siblingNames={names}
          />
        );
      })}
    </div>
  );
};
