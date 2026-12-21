import type { StateStorage } from "zustand/middleware";

/**
 * localStorage that never throws: private modes, blocked storage and full
 * quotas just mean nothing is saved. Reads return null; writes are dropped.
 */
export const safeLocalStorage = (
  canWrite: () => boolean = () => true,
): StateStorage => ({
  getItem: (name) => {
    try {
      return localStorage.getItem(name);
    } catch {
      return null;
    }
  },
  setItem: (name, value) => {
    try {
      if (canWrite()) localStorage.setItem(name, value);
    } catch {
      /* storage unavailable or full */
    }
  },
  removeItem: (name) => {
    try {
      localStorage.removeItem(name);
    } catch {
      /* storage unavailable */
    }
  },
});
