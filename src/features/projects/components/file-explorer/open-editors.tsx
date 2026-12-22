"use client";

import { ChevronRightIcon, PinIcon, XIcon } from "lucide-react";
import { memo, useState } from "react";

import { FileTypeIcon } from "@/components/file-type-icon";
import { useEditor, useSaveState } from "@/features/editor/hooks/use-editor";
import {
  useEditorStore,
  type GroupIndex,
} from "@/features/editor/store/use-editor-store";
import { revealInEditor } from "@/features/editor/lib/editor-bridge";
import {
  isDesktopViewport,
  showMainView,
} from "@/features/workbench/lib/workspace";
import { cn } from "@/lib/utils";

import type { Id } from "../../../../../convex/_generated/dataModel";
import { useFile } from "../../hooks/use-files";
import { ROW_HEIGHT } from "./constants";
import { IconButton } from "../workspace/icon-button";

/** Rows shown before the list scrolls. */
const VISIBLE_ROWS = 8;

interface OpenEditorRowProps {
  projectId: Id<"projects">;
  fileId: Id<"files">;
  group: GroupIndex;
  isActive: boolean;
  isPinned: boolean;
}

const OpenEditorRow = memo(function OpenEditorRow({
  projectId,
  fileId,
  group,
  isActive,
  isPinned,
}: OpenEditorRowProps) {
  const file = useFile(fileId);
  const saveState = useSaveState(fileId);
  const isDirty = saveState === "dirty" || saveState === "saving";
  const name = file?.name ?? "…";
  const store = useEditorStore.getState;

  const open = () => {
    showMainView(isDesktopViewport(), "code");
    store().setActiveTab(projectId, fileId, { group });
    revealInEditor(fileId);
  };

  return (
    <li
      className={cn(
        "tree-row group/row flex h-7 items-center gap-1.5 pr-2 pl-[34px] text-[13px]",
        isActive ? "text-foreground" : "text-foreground/85",
      )}
    >
      <button
        type="button"
        onClick={open}
        aria-current={isActive ? "true" : undefined}
        className="flex h-full min-w-0 flex-1 items-center gap-1 text-left outline-none focus-visible:outline-2 focus-visible:-outline-offset-2"
      >
        <FileTypeIcon fileName={name} className="size-4 shrink-0" />
        <span className="truncate">{name}</span>
        {isPinned && (
          <PinIcon
            aria-label="Pinned"
            className="text-muted-foreground size-3 shrink-0"
          />
        )}
      </button>
      {isDirty && (
        <span
          role="img"
          aria-label="Unsaved changes"
          className="bg-foreground/70 size-1.5 shrink-0 rounded-full group-hover/row:hidden"
        />
      )}
      <IconButton
        label={`Close ${name}`}
        className="size-5 opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100 pointer-coarse:opacity-100"
        onClick={() => store().closeTab(projectId, fileId, { group })}
      >
        <XIcon className="size-3.5" />
      </IconButton>
    </li>
  );
});

/** VS Code's "Open Editors": every tab of every group, collapsible. */
export const OpenEditors = ({ projectId }: { projectId: Id<"projects"> }) => {
  const { groups, activeGroup } = useEditor(projectId);
  const [collapsed, setCollapsed] = useState(false);
  const count = groups.reduce((sum, group) => sum + group.openTabs.length, 0);

  return (
    <div className="shrink-0 border-t">
      <div className="group/section flex h-7 items-center pr-1">
        <button
          type="button"
          aria-expanded={!collapsed}
          aria-controls="open-editors"
          onClick={() => setCollapsed(!collapsed)}
          className="flex h-full min-w-0 flex-1 items-center gap-1 pl-4 outline-none focus-visible:outline-2 focus-visible:-outline-offset-2"
        >
          <ChevronRightIcon
            aria-hidden
            className={cn(
              "text-muted-foreground size-3.5 shrink-0",
              !collapsed && "rotate-90",
            )}
          />
          <span className="label-micro">Open editors</span>
          {count > 0 && (
            <span className="text-muted-foreground ml-1 font-mono text-[10.5px] tabular-nums">
              {count}
            </span>
          )}
        </button>
        {count > 0 && (
          <div className="section-actions">
            <IconButton
              label="Close all editors"
              className="size-6"
              onClick={() => {
                const store = useEditorStore.getState();
                if (groups.length > 1)
                  store.closeAllTabs(projectId, { group: 1 });
                store.closeAllTabs(projectId, { group: 0 });
              }}
            >
              <XIcon />
            </IconButton>
          </div>
        )}
      </div>
      {!collapsed && (
        <ul
          id="open-editors"
          aria-label="Open editors"
          className="overflow-y-auto pb-1"
          style={{ maxHeight: VISIBLE_ROWS * ROW_HEIGHT }}
        >
          {count === 0 && (
            <li className="text-muted-foreground py-1 pr-4 pl-[34px] text-xs">
              No open files.
            </li>
          )}
          {groups.map((group, index) => {
            const groupIndex: GroupIndex = index === 0 ? 0 : 1;
            return (
              <li key={index} className="contents">
                {groups.length > 1 && (
                  <span className="label-micro block pt-1.5 pb-1 pl-[34px]">
                    Group {index + 1}
                  </span>
                )}
                <ul>
                  {group.openTabs.map((fileId) => (
                    <OpenEditorRow
                      key={fileId}
                      projectId={projectId}
                      fileId={fileId}
                      group={groupIndex}
                      isActive={
                        groupIndex === activeGroup &&
                        group.activeTabId === fileId
                      }
                      isPinned={group.pinnedTabs.includes(fileId)}
                    />
                  ))}
                </ul>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
