"use client";

import { useEffect } from "react";

import { KEYBINDINGS_STORAGE_KEY, useKeybindingStore } from "./store";

/** Loads the saved custom key bindings once the app has hydrated. */
export const KeybindingsController = () => {
  useEffect(() => {
    void useKeybindingStore.persist.rehydrate();
    // Another tab changed a binding: pick it up here too.
    const onStorage = (event: StorageEvent) => {
      if (event.key === KEYBINDINGS_STORAGE_KEY) {
        void useKeybindingStore.persist.rehydrate();
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);
  return null;
};
