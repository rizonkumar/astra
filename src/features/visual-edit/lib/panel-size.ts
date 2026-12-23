/** Below this width the panel goes under the page instead of beside it. */
const NARROW = 640;

/** What is left of the panel and of the page at least, in pixels. */
const MIN_WIDTH = { panel: 240, page: 240 };
const MIN_HEIGHT = { panel: 160, page: 120 };

/** The size the user gave the panel, for each place it can be in. */
export interface PanelSize {
  /** Beside the page, in pixels. */
  width: number;
  /** Below the page, as a part of the height: panes differ a lot in height. */
  share: number;
}

export const DEFAULT_SIZE: PanelSize = { width: 288, share: 0.55 };

/** Where the panel goes in a pane of this size, and how large it is there. */
export const placePanel = (
  pane: { width: number; height: number },
  { width, share }: PanelSize,
) => {
  const below = pane.width < NARROW;
  const total = below ? pane.height : pane.width;
  const least = below ? MIN_HEIGHT : MIN_WIDTH;
  // With no room for both minimums, they share what there is.
  const max = Math.max(total - least.page, total / 2);
  const min = Math.min(least.panel, max);
  const wanted = below ? share * total : width;
  return { below, min, max, size: Math.min(max, Math.max(min, wanted)) };
};
