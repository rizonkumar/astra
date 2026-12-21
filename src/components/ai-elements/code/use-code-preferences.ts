"use client";

import { useEffect } from "react";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { useEditorPreferences } from "@/features/editor/store/use-editor-preferences";

interface CodeBlockPreferences {
  /** Line numbers in chat code blocks; off by default. */
  lineNumbers: boolean;
  toggleLineNumbers: () => void;
}

/** Chat code block preferences, remembered per browser. */
export const useCodeBlockPreferences = create<CodeBlockPreferences>()(
  persist(
    (set) => ({
      lineNumbers: false,
      toggleLineNumbers: () =>
        set((store) => ({ lineNumbers: !store.lineNumbers })),
    }),
    {
      name: "flint-chat-code",
      storage: createJSONStorage(() => localStorage),
      partialize: ({ lineNumbers }) => ({ lineNumbers }),
      skipHydration: true,
    },
  ),
);

let hydrated = false;

/**
 * Loads the saved line-number choice and the editor's font size (the Agent
 * layout has no editor to load it) after the first render, so server and
 * client markup match.
 */
export const useHydrateCodePreferences = () => {
  useEffect(() => {
    if (hydrated) return;
    hydrated = true;
    void useCodeBlockPreferences.persist.rehydrate();
    if (!useEditorPreferences.persist.hasHydrated()) {
      void useEditorPreferences.persist.rehydrate();
    }
  }, []);
};

/**
 * Chat code size from the editor's font size: one pixel smaller, as chat
 * text is, kept between 11 and 16 so a large editor font doesn't swamp the
 * narrow panel.
 */
export const useCodeFontSize = () =>
  useEditorPreferences((store) =>
    Math.min(16, Math.max(11, store.fontSize - 1)),
  );
