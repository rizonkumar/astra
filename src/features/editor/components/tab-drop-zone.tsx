"use client";

import { useState, type DragEvent } from "react";

import { cn } from "@/lib/utils";

import type { Id } from "../../../../convex/_generated/dataModel";
import { moveTab } from "../lib/move-tab";
import type { GroupIndex } from "../store/use-editor-store";
import { useTabMoves } from "../store/use-tab-moves";

interface TabDropZoneProps {
  projectId: Id<"projects">;
  group: GroupIndex;
  groupCount: number;
}

/**
 * Lies over a group's file while a tab is dragged: its right half splits an
 * unsplit editor, the other group takes the tab as a whole. It also keeps the
 * drag away from the code editor below.
 */
export const TabDropZone = ({
  projectId,
  group,
  groupCount,
}: TabDropZoneProps) => {
  const dragged = useTabMoves((store) => store.dragged);
  const [isOver, setIsOver] = useState(false);
  if (dragged?.projectId !== projectId) return null;

  const splits = groupCount < 2;
  const accepts = splits || dragged.group !== group;
  const handlers = {
    onDragOver: (event: DragEvent) => {
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      setIsOver(true);
    },
    onDragLeave: () => setIsOver(false),
    onDrop: (event: DragEvent) => {
      event.preventDefault();
      setIsOver(false);
      // The dragged tab may unmount before its dragend fires.
      useTabMoves.getState().endDrag();
      moveTab(projectId, dragged.fileId, dragged.group, {
        group: splits ? 1 : group,
      });
    },
  };

  return (
    <div aria-hidden className="absolute inset-0 z-30">
      {accepts && (
        <div
          {...handlers}
          data-tab-drop={splits ? "split" : "group"}
          className={cn(
            "absolute inset-y-0 right-0 p-2",
            splits ? "w-1/2" : "w-full",
          )}
        >
          <div
            className={cn(
              "border-foreground/25 pointer-events-none flex size-full items-center justify-center rounded-lg border border-dashed transition-colors duration-(--duration-fast)",
              isOver
                ? "bg-foreground/10 border-foreground/50"
                : "bg-foreground/3",
            )}
          >
            <span className="bg-popover text-popover-foreground rounded-sm border px-2 py-1 text-xs">
              {splits ? "Split right" : "Move here"}
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
