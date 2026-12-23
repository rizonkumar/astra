import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import {
  EMPTY_DRAFT,
  mergeDrafts,
  putDraft,
  quotaSafeStorage,
  type ThreadDraft,
} from "../lib/drafts";

const STORAGE_KEY = "flint-drafts";

interface DraftStore {
  drafts: Record<string, ThreadDraft>;
  update: (key: string, change: (draft: ThreadDraft) => ThreadDraft) => void;
  /** Appends `from`'s draft to `to`'s and forgets `from`'s. */
  move: (from: string, to: string) => void;
}

export const useDraftStore = create<DraftStore>()(
  persist(
    (set) => ({
      drafts: {},
      update: (key, change) =>
        set(({ drafts }) => {
          const draft = drafts[key] ?? EMPTY_DRAFT;
          const next = change(draft);
          if (next === draft) return { drafts };
          return {
            drafts: putDraft(drafts, key, { ...next, updatedAt: Date.now() }),
          };
        }),
      move: (from, to) =>
        set(({ drafts }) => {
          const moved = drafts[from];
          if (!moved || from === to) return { drafts };
          const rest = { ...drafts };
          delete rest[from];
          return {
            drafts: putDraft(
              rest,
              to,
              mergeDrafts(drafts[to] ?? EMPTY_DRAFT, moved),
            ),
          };
        }),
    }),
    {
      name: STORAGE_KEY,
      storage: createJSONStorage(() => quotaSafeStorage(() => localStorage)),
      // Rehydrated by the composer after mount to keep SSR markup stable.
      skipHydration: true,
    },
  ),
);

/** Reads what is saved, and again whenever another tab writes it. */
export const syncDrafts = () => {
  void useDraftStore.persist.rehydrate();
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) void useDraftStore.persist.rehydrate();
  };
  window.addEventListener("storage", onStorage);
  return () => window.removeEventListener("storage", onStorage);
};
