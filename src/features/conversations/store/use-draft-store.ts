import { create } from "zustand";
import { persist } from "zustand/middleware";

import { createDraftStorage } from "../lib/draft-storage";
import {
  draftsFor,
  EMPTY_DRAFT,
  mergeDrafts,
  putDraft,
  quotaSafeStorage,
  type OwnedDrafts,
  type ThreadDraft,
} from "../lib/drafts";
import { forgetExtras } from "./use-extra-files";

const STORAGE_KEY = "flint-drafts";

const storage = createDraftStorage<DraftStore>(
  quotaSafeStorage(() => localStorage),
);

/** Saves what was just typed now, rather than in a moment. */
export const flushDrafts = () => storage.flush();

// The last chance before the page is gone, or frozen in the background.
if (typeof window !== "undefined") {
  window.addEventListener("pagehide", flushDrafts);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushDrafts();
  });
}

interface DraftStore extends OwnedDrafts {
  update: (key: string, change: (draft: ThreadDraft) => ThreadDraft) => void;
  /** Appends `from`'s draft to `to`'s and forgets `from`'s. */
  move: (from: string, to: string) => void;
}

export const useDraftStore = create<DraftStore>()(
  persist(
    (set) => ({
      owner: null,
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
      storage,
      // Rehydrated by the composer after mount to keep SSR markup stable.
      skipHydration: true,
    },
  ),
);

/**
 * Keeps saved drafts to whoever is signed in; `null` (signed out) forgets
 * them. Reads them first, so nothing saved is overwritten unseen.
 */
export const claimDrafts = async (userId: string | null) => {
  await useDraftStore.persist.rehydrate();
  const { owner } = useDraftStore.getState();
  if (owner !== null && owner !== userId) forgetExtras();
  useDraftStore.setState((saved) => draftsFor(saved, userId));
  flushDrafts();
};

/**
 * Reads what is saved, and again whenever another tab writes it. Cleaning up
 * saves what is still waiting.
 */
export const syncDrafts = () => {
  void useDraftStore.persist.rehydrate();
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) void useDraftStore.persist.rehydrate();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener("storage", onStorage);
    flushDrafts();
  };
};
