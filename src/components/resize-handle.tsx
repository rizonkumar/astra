"use client";

import { useEffect, useRef } from "react";

import { cn } from "@/lib/utils";

/** Pixels an arrow key moves the edge; with Shift, more. */
const STEP = 16;
const LARGE_STEP = 64;

/** The size a key asks for, before it is kept in bounds; null for other keys. */
export const sizeForKey = (
  { key, shiftKey }: { key: string; shiftKey: boolean },
  {
    size,
    min,
    max,
    side,
  }: Pick<ResizeHandleProps, "size" | "min" | "max"> & {
    side: ResizeHandleProps["side"];
  },
) => {
  const step = shiftKey ? LARGE_STEP : STEP;
  if (key === (side === "left" ? "ArrowLeft" : "ArrowUp")) return size + step;
  if (key === (side === "left" ? "ArrowRight" : "ArrowDown"))
    return size - step;
  if (key === "Home") return min;
  if (key === "End") return max;
  return null;
};

interface ResizeHandleProps {
  label: string;
  /** The edge of the panel it is on. */
  side: "left" | "top";
  /** The panel's size and bounds, in pixels. */
  size: number;
  min: number;
  max: number;
  onResize: (size: number) => void;
  onReset: () => void;
}

/**
 * The edge of a panel: drag it with a mouse or a finger, use the arrow keys,
 * Home and End, or double-click to reset. Put it first in the panel, which
 * has to be `relative`. It captures the pointer, so a drag goes on over a
 * frame, and leaves focus where it was.
 */
export const ResizeHandle = ({
  label,
  side,
  size,
  min,
  max,
  onResize,
  onReset,
}: ResizeHandleProps) => {
  const start = useRef<{ at: number; size: number } | null>(null);
  const isTop = side === "top";
  const keep = (next: number) =>
    onResize(Math.round(Math.min(max, Math.max(min, next))));
  const positionOf = (event: React.PointerEvent) =>
    isTop ? event.clientY : event.clientX;

  const endDrag = () => {
    start.current = null;
    document.body.style.cursor = "";
  };
  // Going away mid-drag must not leave the cursor.
  useEffect(() => () => void (document.body.style.cursor = ""), []);

  return (
    <div
      role="separator"
      aria-orientation={isTop ? "horizontal" : "vertical"}
      aria-label={label}
      aria-valuemin={Math.round(min)}
      aria-valuemax={Math.round(max)}
      aria-valuenow={Math.round(size)}
      aria-valuetext={`${Math.round(size)} pixels`}
      tabIndex={0}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        start.current = { at: positionOf(event), size };
        document.body.style.cursor = isTop ? "row-resize" : "col-resize";
      }}
      onPointerMove={(event) => {
        if (!start.current) return;
        keep(start.current.size + start.current.at - positionOf(event));
      }}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onLostPointerCapture={endDrag}
      onDoubleClick={onReset}
      onKeyDown={(event) => {
        if (event.altKey || event.metaKey || event.ctrlKey) return;
        const next = sizeForKey(event, { size, min, max, side });
        if (next === null) return;
        event.preventDefault();
        keep(next);
      }}
      className={cn(
        "group/resize focus-visible:outline-ring z-10 touch-none outline-none select-none focus-visible:outline-2",
        isTop
          ? "flex h-3 shrink-0 cursor-row-resize items-center justify-center rounded-t-lg focus-visible:-outline-offset-2 pointer-coarse:h-7"
          : "absolute inset-y-0 -left-1 w-2 cursor-col-resize pointer-coarse:-left-3 pointer-coarse:w-6",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "transition-[background-color,opacity] duration-(--duration-fast)",
          isTop
            ? "bg-border group-hover/resize:bg-muted-foreground group-active/resize:bg-muted-foreground h-1 w-9 rounded-full"
            : "bg-muted-foreground pointer-coarse:bg-border absolute inset-y-0 left-1/2 w-px -translate-x-1/2 opacity-0 group-hover/resize:opacity-100 group-active/resize:opacity-100 pointer-coarse:inset-y-auto pointer-coarse:top-1/2 pointer-coarse:h-9 pointer-coarse:w-1 pointer-coarse:-translate-y-1/2 pointer-coarse:rounded-full pointer-coarse:opacity-100",
        )}
      />
    </div>
  );
};
