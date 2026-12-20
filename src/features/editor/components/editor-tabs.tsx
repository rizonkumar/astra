"use client";

import { FileIcon } from "@react-symbols/icons/utils";
import { XIcon } from "lucide-react";
import { useEffect, useRef, type KeyboardEvent, type WheelEvent } from "react";

import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { useFile } from "@/features/projects/hooks/use-files";
import { cn } from "@/lib/utils";

import type { Id } from "../../../../convex/_generated/dataModel";
import { useEditor, useSaveState } from "../hooks/use-editor";

interface TabProps {
  projectId: Id<"projects">;
  fileId: Id<"files">;
}

const Tab = ({ projectId, fileId }: TabProps) => {
  const file = useFile(fileId);
  const saveState = useSaveState(fileId);
  const {
    activeTabId,
    previewTabId,
    setActiveTab,
    pinTab,
    closeTab,
    closeOtherTabs,
    closeAllTabs,
    reopenClosedTab,
  } = useEditor(projectId);

  const tabRef = useRef<HTMLDivElement>(null);
  const isActive = activeTabId === fileId;

  useEffect(() => {
    if (file === null) closeTab(fileId);
  }, [file, fileId, closeTab]);

  useEffect(() => {
    if (isActive)
      tabRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [isActive]);

  const isPreview = previewTabId === fileId;
  const isDirty = saveState === "dirty" || saveState === "saving";
  const hasError = saveState === "error";
  const name = file?.name;

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      setActiveTab(fileId);
    }
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      closeTab(fileId);
    }
  };

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div
          ref={tabRef}
          role="tab"
          tabIndex={isActive ? 0 : -1}
          aria-selected={isActive}
          title={name}
          onClick={() => setActiveTab(fileId)}
          onDoubleClick={() => pinTab(fileId)}
          onAuxClick={(event) => {
            if (event.button === 1) {
              event.preventDefault();
              closeTab(fileId);
            }
          }}
          onKeyDown={handleKeyDown}
          className={cn(
            "group text-muted-foreground hover:text-foreground relative flex h-full max-w-56 shrink-0 cursor-pointer items-center gap-1.5 border-r pr-1 pl-3 text-[13px] outline-none select-none focus-visible:outline-2 focus-visible:-outline-offset-2",
            isActive && "bg-background text-foreground keel-top",
          )}
        >
          {name === undefined ? (
            <Skeleton className="h-3 w-20" />
          ) : (
            <>
              <FileIcon
                fileName={name}
                autoAssign
                className="size-4 shrink-0"
              />
              <span className={cn("truncate", isPreview && "italic")}>
                {name}
              </span>
            </>
          )}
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
                "opacity-0 group-hover:opacity-100",
            )}
          >
            {(isDirty || hasError) && (
              <span
                aria-hidden
                className={cn(
                  "absolute size-2 rounded-full group-hover:hidden",
                  hasError ? "bg-destructive" : "bg-foreground/70",
                )}
              />
            )}
            <XIcon
              className={cn(
                "size-3.5",
                (isDirty || hasError) && "hidden group-hover:block",
              )}
            />
          </button>
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent className="w-48">
        <ContextMenuItem onSelect={() => closeTab(fileId)}>
          Close
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => closeOtherTabs(fileId)}>
          Close others
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem onSelect={closeAllTabs}>Close all</ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem onSelect={reopenClosedTab}>
          Reopen closed tab
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
};

export const EditorTabs = ({ projectId }: { projectId: Id<"projects"> }) => {
  const { openTabs, activeTabId, setActiveTab } = useEditor(projectId);

  const handleArrowKeys = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    const index = activeTabId ? openTabs.indexOf(activeTabId) : -1;
    const offset = event.key === "ArrowRight" ? 1 : -1;
    const next = openTabs[(index + offset + openTabs.length) % openTabs.length];
    if (!next) return;
    event.preventDefault();
    const list = event.currentTarget;
    setActiveTab(next);
    requestAnimationFrame(() =>
      list
        .querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')
        ?.focus(),
    );
  };

  // A vertical wheel scrolls the overflowing tab strip sideways.
  const handleWheel = (event: WheelEvent<HTMLDivElement>) => {
    if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
    event.currentTarget.scrollLeft += event.deltaY;
  };

  if (openTabs.length === 0) return null;

  return (
    <div
      role="tablist"
      aria-label="Open files"
      onKeyDown={handleArrowKeys}
      onWheel={handleWheel}
      className="bg-sidebar flex h-9 shrink-0 overflow-x-auto overflow-y-hidden overscroll-x-contain border-b [scrollbar-width:none] hover:[scrollbar-width:thin]"
    >
      {openTabs.map((fileId) => (
        <Tab key={fileId} projectId={projectId} fileId={fileId} />
      ))}
    </div>
  );
};
