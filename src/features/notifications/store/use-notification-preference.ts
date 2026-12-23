import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

/** "on": this browser is also told while Flint is closed. */
export type PushState = "off" | "on" | "failed";

interface NotificationPreference {
  /** The user turned notifications on in this browser. */
  enabled: boolean;
  setEnabled: (enabled: boolean) => void;
  push: PushState;
  setPush: (push: PushState) => void;
}

/** Kept per browser, like the permission it depends on. */
export const useNotificationPreference = create<NotificationPreference>()(
  persist(
    (set) => ({
      enabled: false,
      setEnabled: (enabled) => set({ enabled }),
      push: "off",
      setPush: (push) => set({ push }),
    }),
    {
      name: "flint-notifications",
      storage: createJSONStorage(() => localStorage),
      partialize: ({ enabled }) => ({ enabled }),
      skipHydration: true,
    },
  ),
);
