"use client";

import { ChevronRightIcon } from "lucide-react";
import { useState, type DragEvent } from "react";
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
import { useEditor } from "@/features/editor/hooks/use-editor";
import { cn } from "@/lib/utils";

import type { Id } from "../../../../../convex/_generated/dataModel";
import type { FileEntry } from "../../../../../convex/lib/files";
import { useFolderContents, useRenameFile } from "../../hooks/use-files";
import { getRowPadding, TREE_DRAG_TYPE } from "./constants";
import { getMutationErrorMessage } from "./errors";
import { useExplorer } from "./explorer-context";
import { LoadingRow } from "./loading-row";
import { NameInput } from "./name-input";

const acceptsDrop = (event: DragEvent) =>
  event.dataTransfer.types.includes(TREE_DRAG_TYPE) ||
  event.dataTransfer.types.includes("Files");

/** Drag-and-drop handlers that target `parentId` (a folder, or the root). */
export const useDropTarget = (parentId: Id<"files"> | undefined) => {
  const { moveInto, uploadInto } = useExplorer();
  const [isOver, setIsOver] = useState(false);

  return {
    isOver,
    handlers: {
      onDragOver: (event: DragEvent) => {
        if (!acceptsDrop(event)) return;
        event.preventDefault();
        event.stopPropagation();
        event.dataTransfer.dropEffect = event.dataTransfer.types.includes(
          TREE_DRAG_TYPE,
        )
          ? "move"
          : "copy";
        setIsOver(true);
      },
      onDragLeave: (event: DragEvent) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setIsOver(false);
        }
      },
      onDrop: (event: DragEvent) => {
        if (!acceptsDrop(event)) return;
        event.preventDefault();
        event.stopPropagation();
        setIsOver(false);
        const draggedId = event.dataTransfer.getData(TREE_DRAG_TYPE);
        if (draggedId) moveInto(draggedId as Id<"files">, parentId);
        else uploadInto(event.dataTransfer, parentId);
      },
    },
  };
};

interface TreeRowProps {
  item: FileEntry;
  level: number;
  path: string;
  isOpen: boolean;
  isFirst: boolean;
}

const TreeRow = ({ item, level, path, isOpen, isFirst }: TreeRowProps) => {
  const {
    projectId,
    selectedId,
    select,
    setExpanded,
    setRenamingId,
    startCreating,
    requestDelete,
  } = useExplorer();
  const { activeTabId, openFile } = useEditor(projectId);
  const isFolder = item.type === "folder";
  const isSelected = selectedId === item._id;
  const dropParent = isFolder ? item._id : item.parentId;
  const { isOver, handlers } = useDropTarget(dropParent);

  const activate = () => {
    select(item);
    if (isFolder) setExpanded(item._id, !isOpen);
    else openFile(item._id);
  };

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div
          role="treeitem"
          aria-level={level + 1}
          aria-selected={isSelected}
          aria-expanded={isFolder ? isOpen : undefined}
          aria-current={activeTabId === item._id ? "page" : undefined}
          tabIndex={isSelected || (selectedId === null && isFirst) ? 0 : -1}
          data-id={item._id}
          data-type={item.type}
          data-parent-id={item.parentId ?? ""}
          data-open={isOpen}
          draggable
          onDragStart={(event) => {
            event.dataTransfer.setData(TREE_DRAG_TYPE, item._id);
            event.dataTransfer.effectAllowed = "move";
          }}
          {...handlers}
          onClick={activate}
          onDoubleClick={() =>
            !isFolder && openFile(item._id, { pinned: true })
          }
          onFocus={() => select(item)}
          className={cn(
            "hover:bg-muted/60 flex h-7 cursor-pointer items-center gap-1 pr-2 text-[13px] outline-none select-none focus-visible:outline-2 focus-visible:-outline-offset-2",
            isSelected && "bg-muted keel-left",
            activeTabId === item._id ? "text-foreground" : "text-foreground/85",
            isOver && "bg-primary/10",
          )}
          style={{ paddingLeft: getRowPadding(level, !isFolder) }}
        >
          {isFolder && (
            <ChevronRightIcon
              aria-hidden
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
          <span className="truncate">{item.name}</span>
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent
        className="w-56"
        onCloseAutoFocus={(event) => event.preventDefault()}
      >
        <ContextMenuItem onSelect={() => startCreating("file", dropParent)}>
          New file…
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => startCreating("folder", dropParent)}>
          New folder…
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem
          onSelect={() =>
            navigator.clipboard.writeText(path).then(
              () => toast.success("Path copied"),
              () => toast.error("Couldn't copy the path"),
            )
          }
        >
          Copy path
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => setRenamingId(item._id)}>
          Rename…
          <ContextMenuShortcut>F2</ContextMenuShortcut>
        </ContextMenuItem>
        <ContextMenuItem
          variant="destructive"
          onSelect={() => requestDelete(item)}
        >
          Delete…
          <ContextMenuShortcut>Del</ContextMenuShortcut>
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
};

interface TreeNodeProps {
  item: FileEntry;
  level: number;
  parentPath: string;
  isFirst: boolean;
}

export const TreeNode = ({
  item,
  level,
  parentPath,
  isFirst,
}: TreeNodeProps) => {
  const { expanded, renamingId, setRenamingId } = useExplorer();
  const renameFile = useRenameFile();
  const isOpen = item.type === "folder" && expanded.has(item._id);
  const path = parentPath ? `${parentPath}/${item.name}` : item.name;

  const handleRename = (name: string | null) => {
    setRenamingId(null);
    if (!name) return;
    renameFile({ id: item._id, newName: name }).catch((error: unknown) =>
      toast.error(getMutationErrorMessage(error, "Couldn't rename")),
    );
  };

  return (
    <>
      {renamingId === item._id ? (
        <NameInput
          type={item.type}
          level={level}
          defaultValue={item.name}
          isOpen={isOpen}
          onDone={handleRename}
        />
      ) : (
        <TreeRow
          item={item}
          level={level}
          path={path}
          isOpen={isOpen}
          isFirst={isFirst}
        />
      )}
      {isOpen && (
        <TreeChildren parentId={item._id} level={level + 1} parentPath={path} />
      )}
    </>
  );
};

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
  const { projectId, creating, finishCreating } = useExplorer();
  const children = useFolderContents({ projectId, parentId });
  const isCreatingHere = creating !== null && creating.parentId === parentId;

  return (
    <div role={level === 0 ? "none" : "group"}>
      {isCreatingHere && (
        <NameInput type={creating.type} level={level} onDone={finishCreating} />
      )}
      {children === undefined && <LoadingRow level={level} />}
      {children?.map((child, index) => (
        <TreeNode
          key={child._id}
          item={child}
          level={level}
          parentPath={parentPath}
          isFirst={level === 0 && index === 0}
        />
      ))}
    </div>
  );
};
