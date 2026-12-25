import { safeLocalStorage } from "./safe-storage";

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

let takingOver = false;

/** `localStorage` for a store that takes over parts of what other tabs save. */
export const followedStorage = () => safeLocalStorage(() => !takingOver);

/**
 * Changes a store of `followedStorage` without saving it: it is what another
 * tab just saved. Tabs that saved it again would answer each other, for ever
 * when two of them change something at the same moment.
 */
export const takeOver = (change: () => void) => {
  takingOver = true;
  try {
    change();
  } finally {
    takingOver = false;
  }
};
