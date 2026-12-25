import { useEffect } from "react";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { followOtherTabs } from "@/features/settings/lib/follow-tabs";

import type {
  MinimapRender,
  MinimapSize,
  MinimapSlider,
} from "../extensions/minimap/layout";

export interface EditorPreferences {
  fontSize: number;
  tabSize: number;
  wordWrap: boolean;
  minimap: boolean;
  /** Show the minimap's viewport slider on hover only, or always. */
  minimapSlider: MinimapSlider;
  /** Draw characters as blocks or as tiny glyphs. */
  minimapRender: MinimapRender;
  /** Keep lines at full scale (scrolling with the editor) or shrink to fit. */
  minimapSize: MinimapSize;
  lineNumbers: boolean;
  /** The lines that open the blocks around the code in view stay on top. */
  stickyScroll: boolean;
  /** Who last changed each line, beside it. */
  blame: boolean;
  /** Which lines the tests ran, beside them, after a run with coverage. */
  coverage: boolean;
  /** Errors, completions and types for TypeScript and JavaScript files. */
  codeIntelligence: boolean;
  /** Run Prettier on the open file when saving with ⌘S. */
  formatOnSave: boolean;
  /** Tab turns "ul>li*3" and "m10" into HTML, JSX and CSS. */
  emmet: boolean;
  /** Lines lose the spaces at their end when the file is saved. */
  trimTrailingWhitespace: boolean;
  /** A saved file ends with a line break. */
  insertFinalNewline: boolean;
  /** Vim keys in the editor. */
  vimMode: boolean;
  /** Pause after typing before AI autocomplete asks for a suggestion. */
  autocompleteDelay: number;
  /**
   * Autocomplete, quick edit and the agent. Off makes Flint a plain code
   * editor (like VS Code's `chat.disableAIFeatures`).
   */
  aiFeatures: boolean;
}

export const FONT_SIZE_RANGE = { min: 10, max: 24 } as const;
export const TAB_SIZES = [2, 4, 8] as const;
export const AUTOCOMPLETE_DELAY_RANGE = {
  min: 150,
  max: 1500,
  step: 50,
} as const;

export const DEFAULT_EDITOR_PREFERENCES: EditorPreferences = {
  fontSize: 13,
  tabSize: 2,
  wordWrap: false,
  minimap: true,
  minimapSlider: "mouseover",
  minimapRender: "blocks",
  minimapSize: "proportional",
  lineNumbers: true,
  stickyScroll: true,
  blame: false,
  coverage: true,
  codeIntelligence: true,
  formatOnSave: false,
  emmet: true,
  trimTrailingWhitespace: false,
  insertFinalNewline: false,
  vimMode: false,
  autocompleteDelay: 350,
  aiFeatures: true,
};

type BooleanPreference = {
  [Key in keyof EditorPreferences]: EditorPreferences[Key] extends boolean
    ? Key
    : never;
}[keyof EditorPreferences];

interface EditorPreferencesStore extends EditorPreferences {
  setPreference: <Key extends keyof EditorPreferences>(
    key: Key,
    value: EditorPreferences[Key],
  ) => void;
  togglePreference: (key: BooleanPreference) => void;
  /** Steps the font size by `delta`, or resets it when `delta` is 0. */
  stepFontSize: (delta: number) => void;
  reset: () => void;
}

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

const CHOICES = {
  minimapSlider: ["mouseover", "always"],
  minimapRender: ["blocks", "text"],
  minimapSize: ["proportional", "fit"],
} as const satisfies {
  [
    Key in "minimapSlider" | "minimapRender" | "minimapSize"
  ]: readonly EditorPreferences[Key][];
};

/**
 * Saved preferences over the current ones, with any choice that is no longer
 * an option (an older build's value, a hand edit) put back to its default, so
 * what the menus mark always matches what the editor draws.
 */
export const mergeSavedPreferences = <State extends EditorPreferences>(
  saved: unknown,
  current: State,
): State => {
  const merged = { ...current, ...(saved as Partial<EditorPreferences>) };
  for (const key of Object.keys(CHOICES) as (keyof typeof CHOICES)[]) {
    if (!(CHOICES[key] as readonly string[]).includes(merged[key])) {
      (merged as EditorPreferences)[key] = DEFAULT_EDITOR_PREFERENCES[
        key
      ] as never;
    }
  }
  return merged;
};

/** Editor look and behaviour, persisted per browser and applied live to CodeMirror. */
export const useEditorPreferences = create<EditorPreferencesStore>()(
  persist(
    (set) => ({
      ...DEFAULT_EDITOR_PREFERENCES,
      setPreference: (key, value) => set({ [key]: value }),
      togglePreference: (key) => set((store) => ({ [key]: !store[key] })),
      stepFontSize: (delta) =>
        set((store) => ({
          fontSize:
            delta === 0
              ? DEFAULT_EDITOR_PREFERENCES.fontSize
              : clamp(
                  store.fontSize + delta,
                  FONT_SIZE_RANGE.min,
                  FONT_SIZE_RANGE.max,
                ),
        })),
      // The AI switch is not an editor look: resetting the editor keeps it.
      reset: () =>
        set((store) => ({
          ...DEFAULT_EDITOR_PREFERENCES,
          aiFeatures: store.aiFeatures,
        })),
    }),
    {
      name: "flint-editor-preferences",
      storage: createJSONStorage(() => localStorage),
      merge: mergeSavedPreferences,
      partialize: ({
        fontSize,
        tabSize,
        wordWrap,
        minimap,
        minimapSlider,
        minimapRender,
        minimapSize,
        lineNumbers,
        stickyScroll,
        blame,
        coverage,
        codeIntelligence,
        formatOnSave,
        emmet,
        trimTrailingWhitespace,
        insertFinalNewline,
        vimMode,
        autocompleteDelay,
        aiFeatures,
      }) => ({
        fontSize,
        tabSize,
        wordWrap,
        minimap,
        minimapSlider,
        minimapRender,
        minimapSize,
        lineNumbers,
        stickyScroll,
        blame,
        coverage,
        codeIntelligence,
        formatOnSave,
        emmet,
        trimTrailingWhitespace,
        insertFinalNewline,
        vimMode,
        autocompleteDelay,
        aiFeatures,
      }),
      skipHydration: true,
    },
  ),
);

followOtherTabs(useEditorPreferences);

/** Whether AI features are on now, for code outside React. */
export const aiFeaturesOn = () => useEditorPreferences.getState().aiFeatures;

/** Turns AI features (autocomplete, quick edit, the agent) on or off. */
export const setAiFeatures = (on: boolean) =>
  useEditorPreferences.getState().setPreference("aiFeatures", on);

/**
 * Whether AI features are on, re-rendering when the switch changes. Loads the
 * saved value on any page (the editor preferences otherwise load with the IDE).
 */
export const useAiFeatures = () => {
  useEffect(() => {
    if (!useEditorPreferences.persist.hasHydrated()) {
      void useEditorPreferences.persist.rehydrate();
    }
  }, []);
  return useEditorPreferences((store) => store.aiFeatures);
};
