import type {
  MinimapRender,
  MinimapSize,
  MinimapSlider,
} from "../extensions/minimap/layout";

interface Choice<Value extends string> {
  key: "minimapSlider" | "minimapRender" | "minimapSize";
  label: string;
  description: string;
  options: readonly { value: Value; label: string }[];
}

/**
 * The minimap's settings, listed once for Settings → Editor and the
 * minimap's right-click menu.
 */
export const MINIMAP_CHOICES = [
  {
    key: "minimapSlider",
    label: "Show slider",
    description: "The box that marks the visible part of the file.",
    options: [
      { value: "mouseover", label: "On hover" },
      { value: "always", label: "Always" },
    ],
  } satisfies Choice<MinimapSlider>,
  {
    key: "minimapRender",
    label: "Render characters as",
    description: "Blocks are quieter; text shows tiny real glyphs.",
    options: [
      { value: "blocks", label: "Blocks" },
      { value: "text", label: "Text" },
    ],
  } satisfies Choice<MinimapRender>,
  {
    key: "minimapSize",
    label: "Size",
    description:
      "Proportional keeps lines at full scale and scrolls; fit shrinks long files to the pane.",
    options: [
      { value: "proportional", label: "Proportional" },
      { value: "fit", label: "Fit" },
    ],
  } satisfies Choice<MinimapSize>,
] as const;
