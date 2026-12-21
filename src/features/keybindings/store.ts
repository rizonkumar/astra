import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import {
  cleanKeybinding,
  isValidKeybinding,
  keybindingsEqual,
  type Keybinding,
} from "./core";
import { defaultKeybinding, getCommand } from "./registry";

/** localStorage key of the saved custom bindings. */
export const KEYBINDINGS_STORAGE_KEY = "flint-keybindings";

/** Per command: the user's binding, or null when they removed it. */
export type KeybindingOverrides = Record<string, Keybinding | null>;

interface KeybindingStore {
  overrides: KeybindingOverrides;
  /** Binds `id` (null removes its key). Setting the default clears the override. */
  setBinding: (id: string, binding: Keybinding | null) => void;
  /** Several changes at once (a swap). */
  setBindings: (changes: Record<string, Keybinding | null>) => void;
  reset: (id: string) => void;
  resetAll: () => void;
}

const apply = (
  overrides: KeybindingOverrides,
  changes: Record<string, Keybinding | null>,
) => {
  const next = { ...overrides };
  for (const [id, binding] of Object.entries(changes)) {
    const command = getCommand(id);
    if (!command || command.fixed) continue;
    const fallback = defaultKeybinding(id);
    // Compare on both platforms so a default stays a default everywhere.
    const isDefault =
      keybindingsEqual(binding, fallback, true) &&
      keybindingsEqual(binding, fallback, false);
    if (isDefault) delete next[id];
    else next[id] = binding ? cleanKeybinding(binding) : null;
  }
  return next;
};

/** Drops entries for commands that no longer exist or values that don't parse. */
const sanitize = (value: unknown): KeybindingOverrides => {
  if (!value || typeof value !== "object") return {};
  const result: KeybindingOverrides = {};
  for (const [id, binding] of Object.entries(value)) {
    if (!getCommand(id)) continue;
    if (binding === null) result[id] = null;
    else if (isValidKeybinding(binding)) result[id] = cleanKeybinding(binding);
  }
  return result;
};

/** Custom key bindings, saved in this browser like the other preferences. */
export const useKeybindingStore = create<KeybindingStore>()(
  persist(
    (set) => ({
      overrides: {},
      setBinding: (id, binding) =>
        set((state) => ({
          overrides: apply(state.overrides, { [id]: binding }),
        })),
      setBindings: (changes) =>
        set((state) => ({ overrides: apply(state.overrides, changes) })),
      reset: (id) =>
        set((state) => {
          const next = { ...state.overrides };
          delete next[id];
          return { overrides: next };
        }),
      resetAll: () => set({ overrides: {} }),
    }),
    {
      name: KEYBINDINGS_STORAGE_KEY,
      version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({ overrides: state.overrides }),
      // Read after hydration (see `KeybindingsController`) so the server
      // render and the first client render show the same default keys.
      skipHydration: true,
      merge: (persisted, current) => ({
        ...current,
        overrides: sanitize(
          (persisted as { overrides?: unknown } | undefined)?.overrides,
        ),
      }),
    },
  ),
);

/** The binding in effect for a command: the user's, else the default. */
export const resolveKeybinding = (
  id: string,
  overrides: KeybindingOverrides,
): Keybinding | null =>
  Object.hasOwn(overrides, id) ? overrides[id] : defaultKeybinding(id);

/** Non-React read of the binding in effect now. */
export const getKeybinding = (id: string) =>
  resolveKeybinding(id, useKeybindingStore.getState().overrides);

/** The binding in effect for a command; re-renders when the user changes it. */
export const useKeybinding = (id: string) =>
  useKeybindingStore((state) => resolveKeybinding(id, state.overrides));

export const isModified = (id: string, overrides: KeybindingOverrides) =>
  Object.hasOwn(overrides, id);

/** Marks an element that records key presses (Settings → Keyboard shortcuts). */
export const KEY_RECORDER_ATTRIBUTE = "data-key-recorder";

/**
 * While a key recorder has focus, every shortcut listener stands down so the
 * key press only reaches the recorder. Read from focus rather than a flag set
 * by focus events, so it can't go stale when React re-runs effects.
 */
export const isRecordingKeys = () =>
  typeof document !== "undefined" &&
  document.activeElement?.hasAttribute(KEY_RECORDER_ATTRIBUTE) === true;
