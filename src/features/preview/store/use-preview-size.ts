import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import {
  clampSide,
  DEFAULT_PREVIEW_SIZE,
  readPreviewSize,
  type PreviewDevice,
  type PreviewSize,
} from "../lib/preview-devices";

interface PreviewSizeStore extends PreviewSize {
  setDevice: (device: PreviewDevice) => void;
  rotate: () => void;
  /** Shows the page at a size of its own. */
  setCustom: (size: { width: number; height: number }) => void;
}

/** The size previews show the app at, in both layouts, saved in this browser. */
export const usePreviewSize = create<PreviewSizeStore>()(
  persist(
    (set) => ({
      ...DEFAULT_PREVIEW_SIZE,
      setDevice: (device) => set({ device }),
      rotate: () =>
        set(({ device, rotated, width, height }) =>
          device === "custom"
            ? { width: height, height: width }
            : { rotated: !rotated },
        ),
      setCustom: ({ width, height }) =>
        set({
          device: "custom",
          width: clampSide(width),
          height: clampSide(height),
        }),
    }),
    {
      name: "flint-preview-size",
      storage: createJSONStorage(() => localStorage),
      partialize: ({ device, rotated, width, height }) => ({
        device,
        rotated,
        width,
        height,
      }),
      merge: (saved, store) => ({ ...store, ...readPreviewSize(saved) }),
    },
  ),
);
