export interface Size {
  width: number;
  height: number;
}

const STEPS = [
  0.05, 0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32,
];
const MIN_ZOOM = STEPS[0];
const MAX_ZOOM = STEPS[STEPS.length - 1];
/** Browsers stop laying out boxes much larger than this. */
const MAX_SIDE = 30_000;
/** A drawing scales without blurring, so a small one may fill the pane. */
const MAX_DRAWING_FIT = 8;

export const clampZoom = (zoom: number, { width, height }: Size) =>
  Math.min(
    Math.max(zoom, MIN_ZOOM),
    MAX_ZOOM,
    Math.max(MAX_SIDE / Math.max(width, height, 1), MIN_ZOOM),
  );

/** The zoom at which all of it shows; pixels are never enlarged. */
export const fitZoom = (size: Size, room: Size, isDrawing: boolean) => {
  if (room.width <= 0 || room.height <= 0) return 1;
  const fit = Math.min(
    room.width / Math.max(size.width, 1),
    room.height / Math.max(size.height, 1),
  );
  return Math.min(fit, isDrawing ? MAX_DRAWING_FIT : 1);
};

/** The next round zoom in (1) or out (-1). */
export const stepZoom = (zoom: number, direction: 1 | -1) =>
  direction === 1
    ? (STEPS.find((step) => step > zoom * 1.001) ?? MAX_ZOOM)
    : (STEPS.findLast((step) => step < zoom * 0.999) ?? MIN_ZOOM);

export const zoomLabel = (zoom: number) => {
  const percent = zoom * 100;
  return `${percent < 10 ? Number(percent.toFixed(1)) : Math.round(percent)}%`;
};
