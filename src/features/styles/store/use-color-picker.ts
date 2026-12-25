import type { EditorView } from "@codemirror/view";
import { create } from "zustand";

import type { ParsedColor } from "../lib/color-text";

/** The colour being changed. Its place is kept by the editor it is in. */
export interface ColorPick {
  view: EditorView;
  /** The text as it was when picking began. */
  text: string;
  color: ParsedColor;
  /** In a Tailwind class, where "_" stands for a space. */
  inClass: boolean;
}

interface ColorPickerStore {
  pick: ColorPick | null;
}

export const useColorPicker = create<ColorPickerStore>(() => ({ pick: null }));
