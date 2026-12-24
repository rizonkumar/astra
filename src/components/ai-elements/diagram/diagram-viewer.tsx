"use client";

import { MinusIcon, PlusIcon } from "lucide-react";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

import type { Drawing } from "./draw";
import { fitZoom, MAX_ZOOM, MIN_ZOOM, startZoom, zoomBy } from "./zoom";

/** Room around the diagram inside the view. */
const PADDING = 32;

/**
 * A diagram in a large dialog. It scrolls, drags with the mouse, and zooms
 * with the buttons, + − 0, or ⌘/Ctrl and the wheel (a pinch on a trackpad).
 */
export const DiagramViewer = ({
  drawing,
  name,
  description,
  onClose,
}: {
  drawing: Drawing;
  name: string;
  description: string | null;
  onClose: () => void;
}) => {
  const [view, setView] = useState<HTMLDivElement | null>(null);
  const [sizes, setSizes] = useState<{ fit: number; start: number | null }>({
    fit: 1,
    start: null,
  });
  /** Null to fit the view, whatever size that is; undefined until changed. */
  const [changed, setChanged] = useState<number | null>();
  const chosen = changed === undefined ? sizes.start : changed;
  const zoom = chosen ?? sizes.fit;
  const drag = useRef<{ x: number; y: number } | null>(null);

  useLayoutEffect(() => {
    if (!view) return;
    const measure = () => {
      const room = {
        width: view.clientWidth - PADDING,
        height: view.clientHeight - PADDING,
      };
      setSizes({
        fit: fitZoom(drawing, room),
        start: startZoom(drawing, room),
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(view);
    return () => observer.disconnect();
  }, [view, drawing]);

  /** Zooms around the middle of what is in view. */
  const middle = useRef<{ x: number; y: number } | null>(null);
  const change = (next: number | null) => {
    if (view) {
      middle.current = {
        x: (view.scrollLeft + view.clientWidth / 2) / view.scrollWidth,
        y: (view.scrollTop + view.clientHeight / 2) / view.scrollHeight,
      };
    }
    setChanged(next);
  };
  useLayoutEffect(() => {
    if (!view || !middle.current) return;
    view.scrollTo(
      middle.current.x * view.scrollWidth - view.clientWidth / 2,
      middle.current.y * view.scrollHeight - view.clientHeight / 2,
    );
    middle.current = null;
  }, [view, zoom]);

  const wheelRef = useRef<(steps: number) => void>(() => {});
  useEffect(() => {
    wheelRef.current = (steps) => change(zoomBy(zoom, steps));
  });
  useEffect(() => {
    if (!view) return;
    // Not passive: the browser would zoom the whole page.
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      wheelRef.current(Math.max(-1, Math.min(1, -event.deltaY / 60)));
    };
    view.addEventListener("wheel", onWheel, { passive: false });
    return () => view.removeEventListener("wheel", onWheel);
  }, [view]);

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === "+" || event.key === "=") change(zoomBy(zoom, 1));
    else if (event.key === "-") change(zoomBy(zoom, -1));
    else if (event.key === "0") change(null);
    else return;
    event.preventDefault();
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    event.currentTarget.scrollLeft -= event.clientX - drag.current.x;
    event.currentTarget.scrollTop -= event.clientY - drag.current.y;
    drag.current = { x: event.clientX, y: event.clientY };
  };
  const endDrag = () => {
    drag.current = null;
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        onKeyDown={handleKeyDown}
        className="flex h-[min(90dvh,60rem)] max-w-[calc(100%-1rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(94vw,90rem)] [&>[data-slot=dialog-close]]:top-3 pointer-coarse:[&>[data-slot=dialog-close]]:top-1.5"
      >
        <div className="flex h-13 shrink-0 items-center gap-1 border-b pr-12 pl-4 pointer-coarse:pr-14">
          <DialogTitle className="min-w-0 flex-1 truncate text-[13px] font-medium tracking-normal">
            {name}
          </DialogTitle>
          <DialogDescription className="sr-only">
            {description ? `${description} ` : ""}
            Press plus and minus to zoom, 0 to fit, and the arrow keys to move.
          </DialogDescription>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Zoom out"
            title="Zoom out"
            disabled={zoom <= MIN_ZOOM}
            onClick={() => change(zoomBy(zoom, -1))}
          >
            <MinusIcon />
          </Button>
          <span
            role="status"
            className="text-muted-foreground w-10 text-center text-xs tabular-nums"
          >
            {Math.round(zoom * 100)}%
          </span>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Zoom in"
            title="Zoom in"
            disabled={zoom >= MAX_ZOOM}
            onClick={() => change(zoomBy(zoom, 1))}
          >
            <PlusIcon />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="pointer-coarse:min-w-10"
            disabled={chosen === null}
            onClick={() => change(null)}
          >
            Fit
          </Button>
        </div>
        <div
          ref={setView}
          // Focusable, so the arrow keys scroll it.
          tabIndex={0}
          role="group"
          aria-label="Diagram"
          onPointerDown={(event) => {
            // Touch scrolls by itself.
            if (event.pointerType !== "mouse" || event.button !== 0) return;
            drag.current = { x: event.clientX, y: event.clientY };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={handlePointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          className="bg-background focus-visible:outline-ring flex min-h-0 flex-1 cursor-grab overflow-auto overscroll-contain p-4 focus-visible:outline-2 focus-visible:-outline-offset-2 active:cursor-grabbing"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={drawing.src}
            alt={description ?? name}
            draggable={false}
            className={cn(
              "m-auto max-w-none shrink-0 select-none",
              drawing.gray && "grayscale",
            )}
            style={{
              width: drawing.width * zoom,
              height: drawing.height * zoom,
            }}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
};
