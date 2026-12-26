"use client";

import { Columns2Icon, PinIcon, XIcon } from "lucide-react";
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
  type WheelEvent,
} from "react";
import { toast } from "sonner";

import { FileTypeIcon } from "@/components/file-type-icon";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { Skeleton } from "@/components/ui/skeleton";
import {
  useEditorBranchPath,
  useEditorBranchStore,
} from "@/features/branches/store/use-editor-branch";
import { FileViewToggle } from "@/features/file-view/components/file-view-toggle";
import { IconButton } from "@/features/projects/components/workspace/icon-button";
import { useFile, useFilePath } from "@/features/projects/hooks/use-files";
import { getAction } from "@/features/workbench/actions";
import { useShortcutText } from "@/features/workbench/components/keybinding-kbd";
import { revealInExplorer } from "@/features/workbench/lib/workspace";
import { cn } from "@/lib/utils";

import type { Id } from "../../../../convex/_generated/dataModel";
import {
  useEditorGroup,
  useGroupActions,
  useSaveState,
  type GroupActions,
} from "../hooks/use-editor";
import { focusTab, moveTab, moveTabBy } from "../lib/move-tab";
import { dropPlace, stepTab, type GroupIndex } from "../store/use-editor-store";
import { useTabMoves } from "../store/use-tab-moves";
import { EditorMoreMenu } from "./editor-more-menu";

/** dataTransfer type of a dragged tab; only this app's strips take it. */
const TAB_DRAG_TYPE = "application/x-flint-tab";

interface TabProps {
  projectId: Id<"projects">;
  group: GroupIndex;
  /** Groups on screen. */
  groupCount: number;
  fileId: Id<"files">;
  isActive: boolean;
  /** The strip's one Tab stop: the active tab, or the first when none is. */
  isTabStop: boolean;
  /** Active tab of the focused group: full-strength text; elsewhere it dims. */
  isFocusedActive: boolean;
  isPreview: boolean;
  isPinned: boolean;
  /** The last tab in its group (nothing to close to the right). */
  isLast: boolean;
  isDragged: boolean;
  /** The side of this tab where the dragged one would go. */
  dropEdge: "start" | "end" | null;
  canMoveLeft: boolean;
  canMoveRight: boolean;
  /** Whether it can go to the other group, or start one. */
  canMoveAcross: boolean;
  actions: GroupActions;
}

const copyPath = (path: string) =>
  navigator.clipboard.writeText(path).then(
    () => toast.success("Path copied"),
    () => toast.error("Couldn't copy the path"),
  );

const tabId = (group: GroupIndex, fileId: Id<"files">) =>
  `editor-tab-${group}-${fileId}`;

const focusSelectedTab = (list: HTMLElement | null) =>
  list
    ?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')
    ?.focus();

/** "⌘\" style label for a registry action. */
const useShortcut = (id: Parameters<typeof getAction>[0]) =>
  useShortcutText(id);

const Tab = memo(function Tab({
  projectId,
  group,
  groupCount,
  fileId,
  isActive,
  isTabStop,
  isFocusedActive,
  isPreview,
  isPinned,
  isLast,
  isDragged,
  dropEdge,
  canMoveLeft,
  canMoveRight,
  canMoveAcross,
  actions,
}: TabProps) {
  const file = useFile(fileId);
  const saveState = useSaveState(fileId);
  const [menuOpen, setMenuOpen] = useState(false);
  const segments = useFilePath(menuOpen ? fileId : null);
  const tabRef = useRef<HTMLDivElement>(null);
  const { closeTab, forgetFile } = actions;
  const splitShortcut = useShortcut("editor.split");
  const leftShortcut = useShortcut("editor.moveTabLeft");
  const rightShortcut = useShortcut("editor.moveTabRight");
  /** The last press was by touch: it scrolls the strip, never drags a tab. */
  const byTouch = useRef(false);
  const movedFromMenu = useRef(false);

  // A tab that goes away mid-drag (its file was deleted) gets no dragend.
  useEffect(
    () => () => {
      const { dragged, endDrag } = useTabMoves.getState();
      if (dragged?.fileId === fileId && dragged.group === group) endDrag();
    },
    [fileId, group],
  );

  useEffect(() => {
    if (file === null) forgetFile(fileId);
  }, [file, fileId, forgetFile]);

  const isDirty = saveState === "dirty" || saveState === "saving";
  const hasError = saveState === "error";
  const name = file?.name;

  // Again once the name is in: the tab is wider than while it loaded.
  useEffect(() => {
    if (isActive)
      tabRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [isActive, name]);

  const path = segments?.map((segment) => segment.name).join("/");

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      actions.setActiveTab(fileId);
    }
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      // The focused tab goes away: stay in the strip, on the tab now shown.
      const list = event.currentTarget.closest<HTMLElement>("[data-tab-strip]");
      closeTab(fileId);
      requestAnimationFrame(() => focusSelectedTab(list));
    }
  };

  const moveFromMenu = (move: () => void) => {
    movedFromMenu.current = true;
    move();
  };

  const marker = (isDirty || hasError) && (
    <span
      aria-hidden
      className={cn(
        "absolute size-2 rounded-full group-hover:hidden",
        hasError ? "bg-destructive" : "bg-foreground/70",
      )}
    />
  );

  return (
    <ContextMenu onOpenChange={setMenuOpen}>
      <ContextMenuTrigger asChild>
        {/* The tab and its button side by side: a tab can't hold one. */}
        <div
          ref={tabRef}
          title={name}
          data-pinned={isPinned || undefined}
          draggable
          onPointerDown={(event) => {
            byTouch.current = event.pointerType === "touch";
          }}
          onDragStart={(event) => {
            if (byTouch.current) {
              event.preventDefault();
              return;
            }
            event.dataTransfer.setData(TAB_DRAG_TYPE, fileId);
            event.dataTransfer.effectAllowed = "move";
            useTabMoves
              .getState()
              .startDrag({ projectId, fileId, group, isPinned });
          }}
          onDragEnd={() => useTabMoves.getState().endDrag()}
          onClick={() => actions.setActiveTab(fileId)}
          onDoubleClick={() => actions.keepTab(fileId)}
          onAuxClick={(event) => {
            if (event.button === 1) {
              event.preventDefault();
              closeTab(fileId);
            }
          }}
          className={cn(
            "group text-muted-foreground hover:text-foreground relative flex h-full shrink-0 cursor-pointer items-center border-r pr-1 text-[13px] select-none has-[[role=tab]:focus-visible]:outline-2 has-[[role=tab]:focus-visible]:-outline-offset-2",
            isPinned ? "max-w-40" : "max-w-56",
            isActive && "bg-background",
            isActive &&
              (isFocusedActive ? "text-foreground" : "text-foreground/70"),
            isDragged && "opacity-50",
          )}
        >
          {dropEdge && (
            <span
              aria-hidden
              className={cn(
                "bg-foreground pointer-events-none absolute inset-y-1 z-10 w-0.5 rounded-full",
                dropEdge === "start" ? "left-0" : "right-0",
              )}
            />
          )}
          <div
            id={tabId(group, fileId)}
            role="tab"
            tabIndex={isTabStop ? 0 : -1}
            aria-selected={isActive}
            aria-keyshortcuts="Delete"
            data-file-id={fileId}
            data-group={group}
            onKeyDown={handleKeyDown}
            className={cn(
              "flex h-full min-w-0 items-center gap-1.5 outline-none",
              isPinned ? "pl-2.5" : "pl-3",
            )}
          >
            {name === undefined ? (
              <Skeleton className="h-3 w-20" />
            ) : (
              <>
                <FileTypeIcon fileName={name} className="size-4 shrink-0" />
                <span className={cn("truncate", isPreview && "italic")}>
                  {name}
                </span>
                {(isDirty || hasError) && (
                  <span className="sr-only">
                    {hasError ? ", couldn't save" : ", unsaved changes"}
                  </span>
                )}
              </>
            )}
          </div>
          {isPinned ? (
            <button
              type="button"
              tabIndex={-1}
              title="Unpin"
              aria-label={`Unpin ${name ?? "tab"}`}
              onClick={(event) => {
                event.stopPropagation();
                actions.togglePinnedTab(fileId);
              }}
              className="hover:bg-muted relative ml-2 flex size-5 shrink-0 items-center justify-center rounded-xs"
            >
              {marker}
              <PinIcon
                className={cn(
                  "size-3",
                  (isDirty || hasError) && "hidden group-hover:block",
                )}
              />
            </button>
          ) : (
            <button
              type="button"
              tabIndex={-1}
              title="Close"
              aria-label={`Close ${name ?? "tab"}`}
              onClick={(event) => {
                event.stopPropagation();
                closeTab(fileId);
              }}
              className={cn(
                "hover:bg-muted relative ml-2 flex size-5 shrink-0 items-center justify-center rounded-xs after:absolute after:-inset-2 not-pointer-coarse:after:hidden",
                !isActive &&
                  !isDirty &&
                  !hasError &&
                  "opacity-0 group-hover:opacity-100 group-has-[[role=tab]:focus-visible]:opacity-100 pointer-coarse:opacity-100",
              )}
            >
              {marker}
              <XIcon
                className={cn(
                  "size-3.5",
                  (isDirty || hasError) && "hidden group-hover:block",
                )}
              />
            </button>
          )}
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent
        className="w-56"
        onCloseAutoFocus={(event) => {
          if (!movedFromMenu.current) return;
          movedFromMenu.current = false;
          // The tab this menu belongs to may be in the other group by now.
          event.preventDefault();
          focusTab(projectId, fileId);
        }}
      >
        <ContextMenuItem onSelect={() => closeTab(fileId)}>
          Close
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => actions.closeOtherTabs(fileId)}>
          Close others
        </ContextMenuItem>
        <ContextMenuItem
          disabled={isLast}
          onSelect={() => actions.closeTabsToRight(fileId)}
        >
          Close to the right
        </ContextMenuItem>
        <ContextMenuItem onSelect={actions.closeAllTabs}>
          Close all
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem onSelect={() => actions.togglePinnedTab(fileId)}>
          {isPinned ? "Unpin" : "Pin"}
        </ContextMenuItem>
        {isPreview && (
          <ContextMenuItem onSelect={() => actions.keepTab(fileId)}>
            Keep open
          </ContextMenuItem>
        )}
        <ContextMenuItem
          className="hidden md:flex"
          onSelect={() => {
            actions.setActiveTab(fileId);
            actions.splitEditor();
          }}
        >
          Split right
          {splitShortcut && (
            <ContextMenuShortcut>{splitShortcut}</ContextMenuShortcut>
          )}
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem
          disabled={!canMoveLeft}
          onSelect={() =>
            moveFromMenu(() =>
              moveTabBy(projectId, fileId, group, groupCount, -1),
            )
          }
        >
          Move left
          {leftShortcut && (
            <ContextMenuShortcut>{leftShortcut}</ContextMenuShortcut>
          )}
        </ContextMenuItem>
        <ContextMenuItem
          disabled={!canMoveRight}
          onSelect={() =>
            moveFromMenu(() =>
              moveTabBy(projectId, fileId, group, groupCount, 1),
            )
          }
        >
          Move right
          {rightShortcut && (
            <ContextMenuShortcut>{rightShortcut}</ContextMenuShortcut>
          )}
        </ContextMenuItem>
        <ContextMenuItem
          className="hidden md:flex"
          disabled={!canMoveAcross}
          onSelect={() =>
            moveFromMenu(() =>
              moveTab(projectId, fileId, group, { group: group === 0 ? 1 : 0 }),
            )
          }
        >
          {group === 0 ? "Move to the right side" : "Move to the left side"}
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem
          disabled={!path}
          onSelect={() => path && void copyPath(path)}
        >
          Copy path
        </ContextMenuItem>
        <ContextMenuItem
          disabled={!name}
          onSelect={() => name && void copyPath(name)}
        >
          Copy file name
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => revealInExplorer(fileId)}>
          Reveal in explorer
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem onSelect={actions.reopenClosedTab}>
          Reopen closed tab
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
});

/** Which edges of the strip have hidden tabs behind them. */
const useOverflowEdges = () => {
  const [edges, setEdges] = useState({ start: false, end: false });
  const observerRef = useRef<ResizeObserver | null>(null);

  const measure = useCallback((element: HTMLElement) => {
    const { scrollLeft, scrollWidth, clientWidth } = element;
    const start = scrollLeft > 1;
    const end = scrollLeft + clientWidth < scrollWidth - 1;
    setEdges((current) =>
      current.start === start && current.end === end ? current : { start, end },
    );
  }, []);

  const ref = useCallback(
    (element: HTMLDivElement | null) => {
      observerRef.current?.disconnect();
      if (!element) return;
      const observer = new ResizeObserver(() => {
        // A strip that got narrower keeps the open file's tab in view.
        element
          .querySelector("[aria-selected=true]")
          ?.scrollIntoView({ block: "nearest", inline: "nearest" });
        measure(element);
      });
      observer.observe(element);
      observerRef.current = observer;
    },
    [measure],
  );

  return { edges, ref, measure };
};

interface EditorTabsProps {
  projectId: Id<"projects">;
  group: GroupIndex;
  groupCount: number;
  canSplit: boolean;
  /** Workspace controls (Code/Preview, zen, agent) at the bar's right end. */
  trailing?: ReactNode;
}

export const EditorTabs = ({
  projectId,
  group,
  groupCount,
  canSplit,
  trailing,
}: EditorTabsProps) => {
  const { isFocused, ...strip } = useEditorGroup(projectId, group);
  const { openTabs, activeTabId, previewTabId, pinnedTabs } = strip;
  const dragged = useTabMoves((store) =>
    store.dragged?.projectId === projectId ? store.dragged : null,
  );
  const [overIndex, setOverIndex] = useState<number | null>(null);
  const dropIndex = dragged ? overIndex : null;
  const groupActions = useGroupActions(projectId, group);
  // A branch-only file open by path covers the first group's active tab:
  // no tab shows as selected, and picking one puts the tabs back in view.
  const branchPathOpen = useEditorBranchPath(projectId) !== null && group === 0;
  const actions = useMemo(
    () =>
      branchPathOpen
        ? {
            ...groupActions,
            setActiveTab: (fileId: Id<"files">) => {
              useEditorBranchStore.getState().openPath(projectId, null);
              groupActions.setActiveTab(fileId);
            },
          }
        : groupActions,
    [branchPathOpen, groupActions, projectId],
  );
  const shownTabId = branchPathOpen ? null : activeTabId;
  const shownFile = useFile(shownTabId);
  const { edges, ref, measure } = useOverflowEdges();
  const splitShortcut = useShortcut("editor.split");

  const handleArrowKeys = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    const index = activeTabId ? openTabs.indexOf(activeTabId) : -1;
    const offset = event.key === "ArrowRight" ? 1 : -1;
    const next = openTabs[(index + offset + openTabs.length) % openTabs.length];
    if (!next) return;
    event.preventDefault();
    const list = event.currentTarget;
    actions.setActiveTab(next);
    requestAnimationFrame(() => focusSelectedTab(list));
  };

  /** Where the dragged tab would go in this strip, by the pointer. */
  const placeAt = (event: DragEvent<HTMLDivElement>) => {
    if (!dragged) return null;
    const tabs = [
      ...event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]'),
    ];
    const at = tabs.findIndex((tab) => {
      const { left, width } = tab.getBoundingClientRect();
      return event.clientX < left + width / 2;
    });
    const index = at === -1 ? tabs.length : at;
    return dropPlace(
      strip,
      dragged.fileId,
      dragged.isPinned,
      index,
      dragged.group === group,
    );
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (!dragged) return;
    const place = placeAt(event);
    setOverIndex(place);
    // Where it is already: no drop.
    if (place === null) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    if (!dragged) return;
    event.preventDefault();
    const place = placeAt(event);
    setOverIndex(null);
    // The dragged tab may unmount before its dragend fires.
    useTabMoves.getState().endDrag();
    if (place === null) return;
    moveTab(projectId, dragged.fileId, dragged.group, { group, index: place });
  };

  // A vertical wheel scrolls the overflowing tab strip sideways.
  const handleWheel = (event: WheelEvent<HTMLDivElement>) => {
    if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
    event.currentTarget.scrollLeft += event.deltaY;
  };

  if (openTabs.length === 0 && !trailing) return null;

  /** The mark sits before the tab at the drop's place, or after the last. */
  const dropEdgeOf = (index: number) => {
    if (dropIndex === index) return "start";
    return dropIndex === openTabs.length && index === openTabs.length - 1
      ? "end"
      : null;
  };

  const isLast = group === groupCount - 1;
  const showSplit = canSplit && isLast && openTabs.length > 0;
  const showMore = openTabs.length > 0;

  return (
    // The bar's bottom hairline is an inset shadow, so the active tab's
    // editor-coloured fill covers it and the tab runs into the editor.
    // Its own container: in a split each group's switch fits its own bar.
    <div className="bg-sidebar @container/main flex h-9 shrink-0 shadow-[inset_0_-1px_0_var(--border)]">
      <div className="relative min-w-0 flex-1">
        <div
          ref={ref}
          data-tab-strip
          onKeyDown={handleArrowKeys}
          onWheel={handleWheel}
          onScroll={(event) => measure(event.currentTarget)}
          onDragOver={handleDragOver}
          onDragLeave={(event) => {
            const to = event.relatedTarget as Node | null;
            if (!event.currentTarget.contains(to)) setOverIndex(null);
          }}
          onDrop={handleDrop}
          className="flex h-full overflow-x-auto overflow-y-hidden overscroll-x-contain [scrollbar-width:none] hover:[scrollbar-width:thin]"
        >
          {/* Only the tabs are the list's, not the buttons between them. */}
          <div
            role="tablist"
            aria-label={
              groupCount > 1 ? `Open files, group ${group + 1}` : "Open files"
            }
            aria-owns={openTabs.map((id) => tabId(group, id)).join(" ")}
            className="sr-only"
          />
          {openTabs.map((fileId, index) => (
            <Tab
              key={fileId}
              projectId={projectId}
              group={group}
              groupCount={groupCount}
              fileId={fileId}
              isActive={shownTabId === fileId}
              isTabStop={shownTabId ? shownTabId === fileId : index === 0}
              isFocusedActive={isFocused && shownTabId === fileId}
              isPreview={previewTabId === fileId}
              isPinned={pinnedTabs.includes(fileId)}
              isLast={index === openTabs.length - 1}
              isDragged={dragged?.group === group && dragged.fileId === fileId}
              dropEdge={dropEdgeOf(index)}
              canMoveLeft={
                stepTab(strip, group, groupCount, fileId, -1) !== null
              }
              canMoveRight={
                stepTab(strip, group, groupCount, fileId, 1) !== null
              }
              canMoveAcross={groupCount > 1 || openTabs.length > 1}
              actions={actions}
            />
          ))}
        </div>
        <span
          aria-hidden
          data-visible={edges.start}
          className="tab-fade tab-fade-start"
        />
        <span
          aria-hidden
          data-visible={edges.end}
          className="tab-fade tab-fade-end"
        />
      </div>
      {(showSplit || showMore || trailing) && (
        <div className="flex shrink-0 items-center gap-0.5 px-1">
          {shownTabId && shownFile && !shownFile.storageId && (
            // In a very narrow split the tab needs the room; the command stays.
            <span className="contents @max-[15rem]/main:hidden">
              <FileViewToggle fileId={shownTabId} name={shownFile.name} />
            </span>
          )}
          {showMore && (
            <EditorMoreMenu
              projectId={projectId}
              fileId={shownTabId}
              onCloseAll={actions.closeAllTabs}
            />
          )}
          {showSplit &&
            (groupCount > 1 ? (
              <IconButton label="Close split" onClick={actions.joinGroups}>
                <XIcon />
              </IconButton>
            ) : (
              <IconButton
                label="Split editor right"
                shortcut={splitShortcut}
                onClick={actions.splitEditor}
              >
                <Columns2Icon />
              </IconButton>
            ))}
          {(showSplit || showMore) && trailing && (
            <span
              aria-hidden
              className="bg-border mx-1 h-4 w-px @max-[15rem]/main:hidden"
            />
          )}
          {trailing}
        </div>
      )}
    </div>
  );
};
