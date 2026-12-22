export type PreviewDevice = "responsive" | "phone" | "tablet" | "desktop";

/** Page sizes in CSS pixels. A desktop page fills whatever height there is. */
export const DEVICE_SIZES: Record<
  Exclude<PreviewDevice, "responsive">,
  { label: string; width: number; height: number | null }
> = {
  phone: { label: "Phone", width: 390, height: 844 },
  tablet: { label: "Tablet", width: 820, height: 1180 },
  desktop: { label: "Desktop", width: 1280, height: null },
};

/** The page's size and how far to shrink it to fit; it is never enlarged. */
export const fitDevice = (
  device: Exclude<PreviewDevice, "responsive">,
  pane: { width: number; height: number },
) => {
  const { width, height } = DEVICE_SIZES[device];
  if (pane.width <= 0 || pane.height <= 0) {
    return { width, height: height ?? 800, scale: 1 };
  }
  const scale = Math.min(
    1,
    pane.width / width,
    height ? pane.height / height : 1,
  );
  return { width, height: height ?? Math.round(pane.height / scale), scale };
};
