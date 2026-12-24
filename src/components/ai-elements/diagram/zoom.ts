export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 4;
const STEP = 1.25;
/** A small diagram isn't blown up further than this to fill the view. */
const MAX_FIT = 1.5;

interface Size {
  width: number;
  height: number;
}

/** The most height a reply gives a diagram, unless it can't be read then. */
const MAX_INLINE_HEIGHT = 448;
/** Text is drawn at 14px; below this scale (10.5px) it can't be read. */
const MIN_INLINE_SCALE = 0.75;
/** A block this narrow is on a phone. */
const NARROW = 480;

const clamp = (zoom: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));

/** The zoom at which all of `drawing` is in `view`. */
export const fitZoom = (drawing: Size, view: Size) =>
  view.width > 0 && view.height > 0
    ? clamp(
        Math.min(
          view.width / drawing.width,
          view.height / drawing.height,
          MAX_FIT,
        ),
      )
    : 1;

/**
 * How large a diagram opens: all of it, or null for that, unless a phone would
 * show it too small to read.
 */
export const startZoom = (drawing: Size, view: Size) =>
  view.width > 0 &&
  view.width < NARROW &&
  fitZoom(drawing, view) < MIN_INLINE_SCALE
    ? MIN_INLINE_SCALE
    : null;

export const zoomBy = (zoom: number, steps: number) =>
  clamp(zoom * STEP ** steps);

/**
 * How large a diagram is in a reply `room` pixels wide. One that is too wide
 * to be read there keeps its smallest readable size, and scrolls sideways. On
 * a phone a tall one keeps it too, and takes the height that needs.
 */
export const inlineScale = ({ width, height }: Size, room: number) => {
  if (room <= 0) return 1;
  const fit = Math.min(1, room / width, MAX_INLINE_HEIGHT / height);
  const keepsReadable = room < NARROW || width * MIN_INLINE_SCALE > room;
  return keepsReadable ? Math.max(fit, MIN_INLINE_SCALE) : fit;
};
