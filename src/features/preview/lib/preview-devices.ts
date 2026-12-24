export type PreviewDevice =
  "responsive" | "phone" | "tablet" | "desktop" | "custom";

/** Page sizes in CSS pixels. A desktop page fills whatever height there is. */
export const DEVICE_SIZES: Record<
  Exclude<PreviewDevice, "responsive" | "custom">,
  { label: string; width: number; height: number | null }
> = {
  phone: { label: "Phone", width: 390, height: 844 },
  tablet: { label: "Tablet", width: 820, height: 1180 },
  desktop: { label: "Desktop", width: 1280, height: null },
};

/** The smallest and largest side of a custom size. */
export const MIN_SIDE = 200;
export const MAX_SIDE = 4000;

export interface PreviewSize {
  device: PreviewDevice;
  /** A phone or tablet lying on its side. */
  rotated: boolean;
  /** The custom size, kept while another one is shown. */
  width: number;
  height: number;
}

export const DEFAULT_PREVIEW_SIZE: PreviewSize = {
  device: "responsive",
  rotated: false,
  width: 1024,
  height: 768,
};

/** A whole number of pixels a page can have. */
export const clampSide = (side: number) =>
  Math.round(Math.min(MAX_SIDE, Math.max(MIN_SIDE, side)));

/** What was saved, or typed over in the browser's storage, made usable. */
export const readPreviewSize = (saved: unknown): PreviewSize => {
  const { device, rotated, width, height } = (saved ??
    {}) as Partial<PreviewSize>;
  const side = (value: unknown, fallback: number) =>
    typeof value === "number" && Number.isFinite(value)
      ? clampSide(value)
      : fallback;
  return {
    device:
      device &&
      (device === "responsive" ||
        device === "custom" ||
        Object.hasOwn(DEVICE_SIZES, device))
        ? device
        : DEFAULT_PREVIEW_SIZE.device,
    rotated: rotated === true,
    width: side(width, DEFAULT_PREVIEW_SIZE.width),
    height: side(height, DEFAULT_PREVIEW_SIZE.height),
  };
};

/** Whether turning the page on its side means anything. */
export const canRotate = (device: PreviewDevice) =>
  device === "phone" || device === "tablet" || device === "custom";

/** The page's size; null while it fills the pane. */
export const pageSize = ({ device, rotated, width, height }: PreviewSize) => {
  if (device === "responsive") return null;
  // Turning a custom size swaps its sides, so it is always as it says.
  if (device === "custom") return { width, height };
  const size = DEVICE_SIZES[device];
  return rotated && size.height !== null
    ? { width: size.height, height: size.width }
    : { width: size.width, height: size.height };
};

/** The page's size and how far to shrink it to fit; it is never enlarged. */
export const fitPage = (
  { width, height }: { width: number; height: number | null },
  pane: { width: number; height: number },
  /** Keeps the page from growing back while its edge is dragged. */
  maxScale = 1,
) => {
  if (pane.width <= 0 || pane.height <= 0) {
    return { width, height: height ?? 800, scale: 1 };
  }
  const scale = Math.min(
    maxScale,
    pane.width / width,
    height ? pane.height / height : 1,
  );
  return { width, height: height ?? Math.round(pane.height / scale), scale };
};

export type PageEdge = "right" | "bottom" | "corner";

/**
 * The size after its edge was dragged by `dx` and `dy` on screen. The page
 * sits in the middle and grows both ways, so it changes twice as much and the
 * edge stays under the pointer.
 */
export const dragPage = (
  start: { width: number; height: number; scale: number },
  edge: PageEdge,
  { dx, dy }: { dx: number; dy: number },
) => ({
  width: clampSide(
    edge === "bottom" ? start.width : start.width + (2 * dx) / start.scale,
  ),
  height: clampSide(
    edge === "right" ? start.height : start.height + (2 * dy) / start.scale,
  ),
});

/** Pixels an arrow key moves an edge; with Shift, more. */
const STEP = 10;
const LARGE_STEP = 50;

/** The side a key on an edge asks for; null for other keys. */
export const sideForKey = (
  { key, shiftKey }: { key: string; shiftKey: boolean },
  edge: "right" | "bottom",
  side: number,
) => {
  const step = shiftKey ? LARGE_STEP : STEP;
  if (key === (edge === "right" ? "ArrowRight" : "ArrowDown")) {
    return clampSide(side + step);
  }
  if (key === (edge === "right" ? "ArrowLeft" : "ArrowUp")) {
    return clampSide(side - step);
  }
  if (key === "Home") return MIN_SIDE;
  if (key === "End") return MAX_SIDE;
  return null;
};
