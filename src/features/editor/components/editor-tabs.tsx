"use client";

import { Columns2Icon, PinIcon, XIcon } from "lucide-react";
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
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
import { MarkdownPreviewToggle } from "@/features/markdown-preview/components/markdown-preview-toggle";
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
import type { GroupIndex } from "../store/use-editor-store";
import { EditorMoreMenu } from "./editor-more-menu";

interface TabProps {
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
  actions: GroupActions;
}

const copyPath = (path: string) =>
  navigator.clipboard.writeText(path).then(
    () => toast.success("Path copied"),
    () => toast.error("Couldn't copy the path"),
  );

const focusSelectedTab = (list: HTMLElement | null) =>
  list
    ?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')
    ?.focus();

/** "⌘\" style label for a registry action. */
const useShortcut = (id: Parameters<typeof getAction>[0]) =>
  useShortcutText(id);

const Tab = memo(function Tab({
  fileId,
  isActive,
  isTabStop,
  isFocusedActive,
  isPreview,
  isPinned,
  isLast,
  actions,
}: TabProps) {
  const file = useFile(fileId);
  const saveState = useSaveState(fileId);
  const [menuOpen, setMenuOpen] = useState(false);
  const segments = useFilePath(menuOpen ? fileId : null);
  const tabRef = useRef<HTMLDivElement>(null);
  const { closeTab, forgetFile } = actions;
  const splitShortcut = useShortcut("editor.split");

  useEffect(() => {
    if (file === null) forgetFile(fileId);
  }, [file, fileId, forgetFile]);

  useEffect(() => {
    if (isActive)
      tabRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [isActive]);

  const isDirty = saveState === "dirty" || saveState === "saving";
  const hasError = saveState === "error";
  const name = file?.name;
  const path = segments?.map((segment) => segment.name).join("/");

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      actions.setActiveTab(fileId);
    }
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      // The focused tab goes away: stay in the strip, on the tab now shown.
      const list = event.currentTarget.parentElement;
      closeTab(fileId);
      requestAnimationFrame(() => focusSelectedTab(list));
    }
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
        <div
          ref={tabRef}
          role="tab"
          tabIndex={isTabStop ? 0 : -1}
          aria-selected={isActive}
          title={name}
          data-pinned={isPinned || undefined}
          onClick={() => actions.setActiveTab(fileId)}
          onDoubleClick={() => actions.keepTab(fileId)}
          onAuxClick={(event) => {
            if (event.button === 1) {
              event.preventDefault();
              closeTab(fileId);
            }
          }}
          onKeyDown={handleKeyDown}
          className={cn(
            "group text-muted-foreground hover:text-foreground relative flex h-full shrink-0 cursor-pointer items-center gap-1.5 border-r pr-1 text-[13px] outline-none select-none focus-visible:outline-2 focus-visible:-outline-offset-2",
            isPinned ? "max-w-40 pl-2.5" : "max-w-56 pl-3",
            isActive && "bg-background",
            isActive &&
              (isFocusedActive ? "text-foreground" : "text-foreground/70"),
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
          {isPinned ? (
            <button
              type="button"
              tabIndex={-1}
              aria-label={`Unpin ${name ?? "tab"}`}
              onClick={(event) => {
                event.stopPropagation();
                actions.togglePinnedTab(fileId);
              }}
              className="hover:bg-muted relative ml-0.5 flex size-5 shrink-0 items-center justify-center rounded-xs"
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
              aria-label={`Close ${name ?? "tab"}`}
              onClick={(event) => {
                event.stopPropagation();
                closeTab(fileId);
              }}
              className={cn(
                "hover:bg-muted relative ml-0.5 flex size-5 shrink-0 items-center justify-center rounded-xs",
                !isActive &&
                  !isDirty &&
                  !hasError &&
                  "opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100",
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
      <ContextMenuContent className="w-52">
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
      const observer = new ResizeObserver(() => measure(element));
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
  const { openTabs, activeTabId, previewTabId, pinnedTabs, isFocused } =
    useEditorGroup(projectId, group);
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

  // A vertical wheel scrolls the overflowing tab strip sideways.
  const handleWheel = (event: WheelEvent<HTMLDivElement>) => {
    if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
    event.currentTarget.scrollLeft += event.deltaY;
  };

  if (openTabs.length === 0 && !trailing) return null;

  const isLast = group === groupCount - 1;
  const showSplit = canSplit && isLast && openTabs.length > 0;
  const showMore = openTabs.length > 0;

  return (
    // The bar's bottom hairline is an inset shadow, so the active tab's
    // editor-coloured fill covers it and the tab runs into the editor.
    <div className="bg-sidebar flex h-9 shrink-0 shadow-[inset_0_-1px_0_var(--border)]">
      <div className="relative min-w-0 flex-1">
        <div
          ref={ref}
          role="tablist"
          aria-label={
            groupCount > 1 ? `Open files, group ${group + 1}` : "Open files"
          }
          onKeyDown={handleArrowKeys}
          onWheel={handleWheel}
          onScroll={(event) => measure(event.currentTarget)}
          className="flex h-full overflow-x-auto overflow-y-hidden overscroll-x-contain [scrollbar-width:none] hover:[scrollbar-width:thin]"
        >
          {openTabs.map((fileId, index) => (
            <Tab
              key={fileId}
              fileId={fileId}
              isActive={shownTabId === fileId}
              isTabStop={shownTabId ? shownTabId === fileId : index === 0}
              isFocusedActive={isFocused && shownTabId === fileId}
              isPreview={previewTabId === fileId}
              isPinned={pinnedTabs.includes(fileId)}
              isLast={index === openTabs.length - 1}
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
          {shownTabId && <MarkdownPreviewToggle fileId={shownTabId} />}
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
            <span aria-hidden className="bg-border mx-1 h-4 w-px" />
          )}
          {trailing}
        </div>
      )}
    </div>
  );
};
