"use client";

import {
  DownloadIcon,
  ImageOffIcon,
  MaximizeIcon,
  MinusIcon,
  PlusIcon,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";

import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { formatBytes } from "@/features/conversations/lib/binary-files";
import { IconButton } from "@/features/projects/components/workspace/icon-button";
import { cn } from "@/lib/utils";

import {
  clampZoom,
  fitZoom,
  stepZoom,
  zoomLabel,
  type Size,
} from "../lib/zoom";
import { ViewBar, ViewFacts } from "./view-bar";

/** Space kept around the picture, on each side. */
const MARGIN = 24;
const FALLBACK: Size = { width: 300, height: 150 };
const TOUCH = "pointer-coarse:size-9";

/** What stays where it is on screen while the zoom changes. */
interface Anchor {
  /** The place in the picture, 0 to 1 each way. */
  x: number;
  y: number;
  clientX: number;
  clientY: number;
}

export interface ImageViewProps {
  src: string;
  name: string;
  /** Bytes; null while unknown. */
  bytes: number | null;
  /** For a drawing: the size it asks for. It may be enlarged to fit. */
  drawing?: Size | null;
  downloadUrl?: string;
}

/**
 * A picture with zoom: fitted to the pane, or at a size of its own that
 * scrolls. Zooms with the buttons, + − 0 1, ⌘ or Ctrl and the wheel, and two
 * fingers.
 */
export const ImageView = ({
  src,
  name,
  bytes,
  drawing,
  downloadUrl,
}: ImageViewProps) => {
  const [loaded, setLoaded] = useState<Size | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  /** Null: whatever fits. */
  const [chosen, setChosen] = useState<number | null>(null);
  const [room, setRoom] = useState<Size>({ width: 0, height: 0 });
  const scroller = useRef<HTMLDivElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const anchor = useRef<Anchor | null>(null);

  const isDrawing = drawing !== undefined;
  const size = drawing ?? loaded;
  const fit = size ? fitZoom(size, room, isDrawing) : 1;
  const zoom = chosen ?? fit;
  const hasFailed = failed === src;

  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const observer = new ResizeObserver(() =>
      setRoom({
        // Without the scrollbars, which only show once it no longer fits.
        width: element.offsetWidth - MARGIN * 2,
        height: element.offsetHeight - MARGIN * 2,
      }),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [hasFailed]);

  /** Keeps a place on screen (the middle of the pane unless given) in place. */
  const zoomTo = useCallback(
    (next: number, clientX?: number, clientY?: number) => {
      const box = image.current?.getBoundingClientRect();
      const pane = scroller.current?.getBoundingClientRect();
      if (!size || !box || !pane) return;
      const x = clientX ?? pane.left + pane.width / 2;
      const y = clientY ?? pane.top + pane.height / 2;
      anchor.current = {
        x: (x - box.left) / Math.max(box.width, 1),
        y: (y - box.top) / Math.max(box.height, 1),
        clientX: x,
        clientY: y,
      };
      setChosen(clampZoom(next, size));
    },
    [size],
  );

  useLayoutEffect(() => {
    const kept = anchor.current;
    const box = image.current?.getBoundingClientRect();
    anchor.current = null;
    if (!kept || !box || !scroller.current) return;
    scroller.current.scrollLeft += box.left + kept.x * box.width - kept.clientX;
    scroller.current.scrollTop += box.top + kept.y * box.height - kept.clientY;
  }, [zoom]);

  // Not React's own handlers: those can't keep the page from zooming.
  const latest = useRef({ zoom, zoomTo });
  useEffect(() => {
    latest.current = { zoom, zoomTo };
  });
  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    let pinch: { distance: number; zoom: number } | null = null;
    const distanceOf = ([a, b]: TouchList | Touch[]) =>
      Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);

    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      // A mouse wheel moves in large steps, a trackpad in small ones.
      const delta = Math.max(-50, Math.min(50, event.deltaY));
      const { current } = latest;
      current.zoomTo(
        current.zoom * Math.exp(-delta / 100),
        event.clientX,
        event.clientY,
      );
    };
    const onTouchStart = ({ touches }: TouchEvent) => {
      pinch =
        touches.length === 2
          ? { distance: distanceOf(touches), zoom: latest.current.zoom }
          : null;
    };
    const onTouchMove = (event: TouchEvent) => {
      const { touches } = event;
      if (!pinch || touches.length !== 2) return;
      event.preventDefault();
      latest.current.zoomTo(
        (pinch.zoom * distanceOf(touches)) / Math.max(pinch.distance, 1),
        (touches[0].clientX + touches[1].clientX) / 2,
        (touches[0].clientY + touches[1].clientY) / 2,
      );
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    element.addEventListener("touchstart", onTouchStart, { passive: true });
    element.addEventListener("touchmove", onTouchMove, { passive: false });
    return () => {
      element.removeEventListener("wheel", onWheel);
      element.removeEventListener("touchstart", onTouchStart);
      element.removeEventListener("touchmove", onTouchMove);
    };
  }, [hasFailed]);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === "+" || event.key === "=") zoomTo(stepZoom(zoom, 1));
    else if (event.key === "-") zoomTo(stepZoom(zoom, -1));
    else if (event.key === "0") setChosen(null);
    else if (event.key === "1") zoomTo(1);
    else return;
    event.preventDefault();
  };

  const download = downloadUrl && (
    <Button variant="outline" size="sm" asChild>
      <a href={downloadUrl} download={name} target="_blank" rel="noreferrer">
        <DownloadIcon />
        Download
      </a>
    </Button>
  );
  if (hasFailed) {
    return (
      <EmptyState
        icon={ImageOffIcon}
        title="This picture can't be shown"
        className="size-full"
        action={download}
      >
        The file may be damaged, or its type isn&apos;t one the browser knows.
      </EmptyState>
    );
  }

  const facts = [
    size && `${Math.round(size.width)} × ${Math.round(size.height)}`,
    bytes !== null && formatBytes(bytes),
  ].filter(Boolean);
  const limits = size && {
    in: clampZoom(stepZoom(zoom, 1), size) > zoom,
    out: clampZoom(stepZoom(zoom, -1), size) < zoom,
  };

  return (
    <div className="flex size-full min-w-0 flex-col">
      <ViewBar label="Picture">
        <IconButton
          label="Zoom out"
          className={TOUCH}
          disabled={!limits?.out}
          onClick={() => zoomTo(stepZoom(zoom, -1))}
        >
          <MinusIcon />
        </IconButton>
        <span
          role="status"
          aria-label={`Zoom ${zoomLabel(zoom)}`}
          className="text-muted-foreground w-11 shrink-0 text-center text-[11.5px] tabular-nums"
        >
          {size ? zoomLabel(zoom) : ""}
        </span>
        <IconButton
          label="Zoom in"
          className={TOUCH}
          disabled={!limits?.in}
          onClick={() => zoomTo(stepZoom(zoom, 1))}
        >
          <PlusIcon />
        </IconButton>
        <IconButton
          label="Fit in the pane"
          pressed={chosen === null}
          className={TOUCH}
          disabled={!size}
          onClick={() => setChosen(null)}
        >
          <MaximizeIcon />
        </IconButton>
        <IconButton
          label="Actual size"
          pressed={chosen === 1}
          className={cn("text-[11.5px] font-medium tabular-nums", TOUCH)}
          disabled={!size}
          onClick={() => zoomTo(1)}
        >
          1:1
        </IconButton>
        <span className="ml-auto flex min-w-0 items-center">
          <ViewFacts>{facts.join(" · ")}</ViewFacts>
          {downloadUrl && (
            <Button
              variant="ghost"
              size="icon"
              className={cn(
                "text-muted-foreground hover:text-foreground size-7 rounded-sm",
                TOUCH,
              )}
              asChild
            >
              <a
                href={downloadUrl}
                download={name}
                target="_blank"
                rel="noreferrer"
                aria-label={`Download ${name}`}
                title="Download"
              >
                <DownloadIcon />
              </a>
            </Button>
          )}
        </span>
      </ViewBar>
      <div
        ref={scroller}
        role="group"
        aria-label={`${name}. Plus and minus zoom, 0 fits, 1 shows the actual size.`}
        tabIndex={0}
        onKeyDown={onKeyDown}
        className="focus-visible:outline-ring min-h-0 flex-1 touch-pan-x touch-pan-y overflow-auto overscroll-contain outline-none focus-visible:outline-2 focus-visible:-outline-offset-2"
      >
        <div
          // A fitted picture never needs to scroll.
          className={cn(
            "grid min-h-full w-max min-w-full place-items-center",
            chosen === null && "h-full w-full overflow-hidden",
          )}
          style={{ padding: chosen === null ? 0 : MARGIN }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- a storage or data address, shown at any size */}
          <img
            key={isDrawing ? "drawing" : src}
            ref={image}
            src={src}
            alt={name}
            draggable={false}
            onLoad={({ currentTarget }) => {
              const { naturalWidth, naturalHeight } = currentTarget;
              setLoaded(
                naturalWidth && naturalHeight
                  ? { width: naturalWidth, height: naturalHeight }
                  : FALLBACK,
              );
            }}
            onError={() => setFailed(src)}
            onDoubleClick={({ clientX, clientY }) =>
              chosen === null ? zoomTo(1, clientX, clientY) : setChosen(null)
            }
            className={cn(
              "max-w-none bg-[repeating-conic-gradient(var(--muted)_0_25%,var(--background)_0_50%)] bg-size-[16px_16px]",
              !size && "opacity-0",
            )}
            style={{
              ...(size && {
                width: size.width * zoom,
                height: size.height * zoom,
              }),
              // Pixels, not a blur, when looking closely.
              imageRendering: !isDrawing && zoom >= 3 ? "pixelated" : undefined,
            }}
          />
        </div>
      </div>
    </div>
  );
};
