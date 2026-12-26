import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { followOtherTabs } from "@/features/settings/lib/follow-tabs";

import type { Id } from "../../../../convex/_generated/dataModel";

export type Rating = "up" | "down";

/** Most ratings kept; older ones are dropped first. */
const MAX_RATINGS = 500;

interface FeedbackStore {
  /** Thumbs up / down per reply. Local to this browser: there's no backend for it. */
  ratings: Record<string, Rating>;
  rate: (messageId: Id<"messages">, rating: Rating | null) => void;
}

export const useFeedbackStore = create<FeedbackStore>()(
  persist(
    (set) => ({
      ratings: {},
      rate: (messageId, rating) =>
        set((state) => {
          const rest = Object.fromEntries(
            Object.entries(state.ratings).filter(([id]) => id !== messageId),
          );
          const ratings = rating ? { ...rest, [messageId]: rating } : rest;
          const entries = Object.entries(ratings);
          return {
            ratings:
              entries.length > MAX_RATINGS
                ? Object.fromEntries(entries.slice(-MAX_RATINGS))
                : ratings,
          };
        }),
    }),
    {
      name: "flint-feedback",
      storage: createJSONStorage(() => localStorage),
      skipHydration: true,
    },
  ),
);

followOtherTabs(useFeedbackStore);
