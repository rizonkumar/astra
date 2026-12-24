"use client";

import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { useShallow } from "zustand/react/shallow";

import { cn } from "@/lib/utils";

import type { PreviewFrameState } from "../hooks/use-preview-frame";
import {
  dragPage,
  fitPage,
  MAX_SIDE,
  MIN_SIDE,
  pageSize,
  sideForKey,
  type PageEdge,
} from "../lib/preview-devices";
import { usePreviewSize } from "../store/use-preview-size";

/** Holds the edges to drag and the size, so a finger's worth on every side. */
const FRAME_PADDING = 24;

interface Fit {
  width: number;
  height: number;
  scale: number;
}

interface PreviewFrameProps {
  state: PreviewFrameState;
  allow?: string;
  sandbox?: string;
}

const CURSORS: Record<PageEdge, string> = {
  right: "ew-resize",
  bottom: "ns-resize",
  corner: "nwse-resize",
};

/**
 * One edge of the page, beside it, so it never covers the app. It captures the
 * pointer, so a drag goes on over the frame.
 */
const EdgeHandle = ({
  edge,
  fit,
  box,
  onDrag,
  onResize,
}: {
  edge: PageEdge;
  fit: Fit;
  /** The page as it is on screen. */
  box: { width: number; height: number };
  /** The scale to hold while dragging; null once it ended. */
  onDrag: (scale: number | null) => void;
  onResize: (size: { width: number; height: number }) => void;
}) => {
  const start = useRef<{ x: number; y: number; fit: Fit } | null>(null);

  const endDrag = () => {
    if (!start.current) return;
    start.current = null;
    document.body.style.cursor = "";
    onDrag(null);
  };
  // Going away mid-drag must not leave the cursor.
  useEffect(
    () => () => {
      if (start.current) document.body.style.cursor = "";
    },
    [],
  );

  const pointer = {
    onPointerDown: (event: PointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      start.current = { x: event.clientX, y: event.clientY, fit };
      document.body.style.cursor = CURSORS[edge];
      onDrag(fit.scale);
    },
    onPointerMove: (event: PointerEvent<HTMLDivElement>) => {
      const from = start.current;
      if (!from) return;
      const dx = event.clientX - from.x;
      const dy = event.clientY - from.y;
      // A click changes nothing.
      if (dx === 0 && dy === 0) return;
      onResize(dragPage(from.fit, edge, { dx, dy }));
    },
    onPointerUp: endDrag,
    onPointerCancel: endDrag,
    onLostPointerCapture: endDrag,
  };
  const grip =
    "bg-muted-foreground/40 group-hover/edge:bg-muted-foreground group-active/edge:bg-muted-foreground rounded-full transition-colors duration-(--duration-fast)";
  const shared =
    "group/edge focus-visible:outline-ring absolute top-1/2 left-1/2 flex touch-none items-center justify-center rounded-sm outline-none select-none focus-visible:outline-2";

  if (edge === "corner") {
    // Both sides at once is for a pointer; keys have the two edges.
    return (
      <div
        aria-hidden
        {...pointer}
        style={{ marginLeft: box.width / 2, marginTop: box.height / 2 }}
        className={cn(shared, "size-5 cursor-nwse-resize")}
      >
        <span className={cn(grip, "size-1.5")} />
      </div>
    );
  }
  const isRight = edge === "right";
  const side = isRight ? fit.width : fit.height;
  return (
    <div
      role="separator"
      aria-orientation={isRight ? "vertical" : "horizontal"}
      aria-label={isRight ? "Page width" : "Page height"}
      aria-valuemin={MIN_SIDE}
      aria-valuemax={MAX_SIDE}
      aria-valuenow={side}
      aria-valuetext={`${side} pixels`}
      tabIndex={0}
      {...pointer}
      onKeyDown={(event: KeyboardEvent) => {
        if (event.altKey || event.metaKey || event.ctrlKey) return;
        const next = sideForKey(event, edge, side);
        if (next === null) return;
        event.preventDefault();
        onResize({
          width: isRight ? next : fit.width,
          height: isRight ? fit.height : next,
        });
      }}
      style={
        isRight
          ? { marginLeft: box.width / 2, height: box.height }
          : { marginTop: box.height / 2, width: box.width }
      }
      className={cn(
        shared,
        isRight
          ? "w-3 -translate-y-1/2 cursor-ew-resize pointer-coarse:w-5"
          : "h-3 -translate-x-1/2 cursor-ns-resize pointer-coarse:h-5",
      )}
    >
      <span
        className={cn(
          grip,
          isRight ? "h-9 max-h-1/2 w-1" : "h-1 w-9 max-w-1/2",
        )}
      />
    </div>
  );
};

/**
 * The app's frame, filling the pane or held at a size, whose edges can be
 * dragged. The frame's own elements stay the same for every size, so changing
 * it never reloads the app.
 */
export const PreviewFrame = ({ state, allow, sandbox }: PreviewFrameProps) => {
  const { attach, frame } = state;
  const paneRef = useRef<HTMLDivElement>(null);
  const [pane, setPane] = useState({ width: 0, height: 0 });
  const [heldScale, setHeldScale] = useState<number | null>(null);
  const size = usePreviewSize(
    useShallow(({ device, rotated, width, height }) => ({
      device,
      rotated,
      width,
      height,
    })),
  );
  const setCustom = usePreviewSize((store) => store.setCustom);

  useEffect(() => {
    const element = paneRef.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setPane({ width, height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const page = pageSize(size);
  const fit =
    page &&
    fitPage(
      page,
      {
        width: pane.width - FRAME_PADDING * 2,
        height: pane.height - FRAME_PADDING * 2,
      },
      heldScale ?? 1,
    );
  const box = fit && {
    width: Math.round(fit.width * fit.scale),
    height: Math.round(fit.height * fit.scale),
  };

  return (
    <div
      ref={paneRef}
      className={cn(
        "relative size-full overflow-hidden",
        fit && "bg-muted flex items-center justify-center",
      )}
    >
      <div
        className={cn(
          fit ? "shrink-0 overflow-hidden rounded-lg border" : "size-full",
        )}
        style={box ?? undefined}
      >
        <iframe
          key={frame.key}
          ref={attach}
          src={frame.src ?? undefined}
          title="App preview"
          allow={allow}
          sandbox={sandbox}
          className={cn(
            // Light like the white behind it: a page follows its frame's scheme,
            // so a dark Flint would get white text on white.
            "border-0 bg-white scheme-light",
            fit ? "origin-top-left" : "size-full",
          )}
          style={
            fit
              ? {
                  width: fit.width,
                  height: fit.height,
                  transform: `scale(${fit.scale})`,
                }
              : undefined
          }
        />
      </div>
      {fit && box && (
        <>
          <p className="text-muted-foreground pointer-events-none absolute inset-x-0 top-1 truncate text-center font-mono text-[11px] leading-4 tabular-nums">
            {fit.width} × {fit.height}
            {fit.scale < 1 && ` · ${Math.round(fit.scale * 100)}%`}
          </p>
          {(["right", "bottom", "corner"] as const).map((edge) => (
            <EdgeHandle
              key={edge}
              edge={edge}
              fit={fit}
              box={box}
              onDrag={setHeldScale}
              onResize={setCustom}
            />
          ))}
        </>
      )}
    </div>
  );
};
