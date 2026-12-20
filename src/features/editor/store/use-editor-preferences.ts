import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

export interface EditorPreferences {
  fontSize: number;
  tabSize: number;
  wordWrap: boolean;
  minimap: boolean;
  lineNumbers: boolean;
  /** Pause after typing before AI autocomplete asks for a suggestion. */
  autocompleteDelay: number;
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
  lineNumbers: true,
  autocompleteDelay: 350,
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
      reset: () => set(DEFAULT_EDITOR_PREFERENCES),
    }),
    {
      name: "flint-editor-preferences",
      storage: createJSONStorage(() => localStorage),
      partialize: ({
        fontSize,
        tabSize,
        wordWrap,
        minimap,
        lineNumbers,
        autocompleteDelay,
      }) => ({
        fontSize,
        tabSize,
        wordWrap,
        minimap,
        lineNumbers,
        autocompleteDelay,
      }),
      skipHydration: true,
    },
  ),
);
