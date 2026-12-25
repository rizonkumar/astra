interface SavedStore {
  persist: {
    getOptions: () => { name?: string };
    hasHydrated: () => boolean;
    rehydrate: () => Promise<void> | void;
  };
}

/**
 * Reads a saved store again whenever another tab writes it, so that this
 * tab's next change doesn't write over what was added there.
 */
export const followOtherTabs = ({ persist }: SavedStore) => {
  if (typeof window === "undefined") return;
  window.addEventListener("storage", ({ key, newValue }) => {
    if (key !== persist.getOptions().name || newValue === null) return;
    // Before that nothing is written, and the first read gets it all.
    if (persist.hasHydrated()) void persist.rehydrate();
  });
};
