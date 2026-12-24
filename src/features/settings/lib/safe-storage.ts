import type { StateStorage } from "zustand/middleware";

/**
 * Browser storage that never throws: private modes, blocked storage and full
 * quotas just mean nothing is saved. Reads return null; writes are dropped.
 */
export const safeStorage = (
  storage: () => Storage,
  canWrite: () => boolean = () => true,
): StateStorage => ({
  getItem: (name) => {
    try {
      return storage().getItem(name);
    } catch {
      return null;
    }
  },
  setItem: (name, value) => {
    try {
      if (canWrite()) storage().setItem(name, value);
    } catch {
      /* storage unavailable or full */
    }
  },
  removeItem: (name) => {
    try {
      storage().removeItem(name);
    } catch {
      /* storage unavailable */
    }
  },
});

export const safeLocalStorage = (canWrite?: () => boolean) =>
  safeStorage(() => localStorage, canWrite);
