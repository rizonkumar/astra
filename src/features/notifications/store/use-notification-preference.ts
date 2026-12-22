import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

interface NotificationPreference {
  /** The user turned notifications on in this browser. */
  enabled: boolean;
  setEnabled: (enabled: boolean) => void;
}

/** Kept per browser, like the permission it depends on. */
export const useNotificationPreference = create<NotificationPreference>()(
  persist(
    (set) => ({
      enabled: false,
      setEnabled: (enabled) => set({ enabled }),
    }),
    {
      name: "flint-notifications",
      storage: createJSONStorage(() => localStorage),
      skipHydration: true,
    },
  ),
);
