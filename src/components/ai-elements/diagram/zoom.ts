export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 4;
const STEP = 1.25;
/** A small diagram isn't blown up further than this to fill the view. */
const MAX_FIT = 1.5;

interface Size {
  width: number;
  height: number;
}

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

export const zoomBy = (zoom: number, steps: number) =>
  clamp(zoom * STEP ** steps);
