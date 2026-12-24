/**
 * Resolves a CSS color token (any syntax, e.g. oklch) to `rgba()` by painting
 * it on a 1px canvas — xterm only understands hex/rgb colors.
 */
export const createColorResolver = (element: HTMLElement) => {
  const styles = getComputedStyle(element);
  const context = document
    .createElement("canvas")
    .getContext("2d", { willReadFrequently: true });

  return (token: string, alpha = 1) => {
    const value = styles.getPropertyValue(token).trim();
    if (!context || !value) return undefined;
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = value;
    context.fillRect(0, 0, 1, 1);
    const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  };
};

/** The foreground over the background, as the `#rrggbb` a decoration needs. */
export const matchColors = (element: HTMLElement) => {
  const color = createColorResolver(element);
  const channels = (token: string) =>
    (color(token)?.match(/[\d.]+/g) ?? ["128", "128", "128"])
      .slice(0, 3)
      .map(Number);
  const front = channels("--foreground");
  const back = channels("--background");
  const mix = (share: number) =>
    `#${front
      .map((value, i) =>
        Math.round(value * share + back[i] * (1 - share))
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")}`;
  return { match: mix(0.2), current: mix(0.42) };
};
