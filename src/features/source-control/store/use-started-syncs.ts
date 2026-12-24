import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { safeStorage } from "@/features/settings/lib/safe-storage";

import type { Id } from "../../../../convex/_generated/dataModel";

/** A push or pull this tab asked for and hasn't told the end of. */
export interface StartedSync {
  id: string;
  projectId: Id<"projects">;
  operation: "push" | "pull";
  owner: string;
  repo: string;
  branch: string;
  /** Files pushed. */
  files: number;
  /** The commit the project was at before. */
  headSha: string | null;
  startedAt: number;
}

interface StartedSyncStore {
  started: Record<string, StartedSync>;
  /** The ones that are this tab's to tell about; not saved. */
  mine: Record<string, true>;
}

/**
 * Kept through a reload, but not beyond the tab: the one that asked for a
 * push says how it ended, also when its panel is closed (`SyncNotifier`).
 */
export const useStartedSyncs = create<StartedSyncStore>()(
  persist((): StartedSyncStore => ({ started: {}, mine: {} }), {
    name: "flint-started-syncs",
    storage: createJSONStorage(() => safeStorage(() => sessionStorage)),
    partialize: ({ started }) => ({ started }),
  }),
);

const { getState, setState } = useStartedSyncs;

/** How long a reloaded tab waits for its former page to let go. */
const LOCK_WAIT_MS = 1000;
const releases = new Map<string, () => void>();

/**
 * Whether a sync is this tab's: a duplicated tab copies the session storage
 * of the first, which still holds the lock.
 */
const lock = async (id: string) => {
  if (typeof navigator === "undefined" || !navigator.locks) return true;
  return await new Promise<boolean>((resolve) => {
    navigator.locks
      .request(
        `flint-sync-${id}`,
        { signal: AbortSignal.timeout(LOCK_WAIT_MS) },
        () => {
          resolve(true);
          return new Promise<void>((release) => releases.set(id, release));
        },
      )
      .catch(() => resolve(false));
  });
};

const without = <T>(record: Record<string, T>, id: string) => {
  const rest = { ...record };
  delete rest[id];
  return rest;
};

/** Remembers a sync that is about to be asked for; returns its id. */
export const beginSync = (sync: Omit<StartedSync, "id" | "startedAt">) => {
  const id = crypto.randomUUID();
  setState(({ started, mine }) => ({
    started: { ...started, [id]: { ...sync, id, startedAt: Date.now() } },
    mine: { ...mine, [id]: true },
  }));
  void lock(id);
  return id;
};

/** Forgets a sync. True once, for whoever tells how it ended. */
export const endSync = (id: string) => {
  if (!getState().started[id]) return false;
  setState(({ started, mine }) => ({
    started: without(started, id),
    mine: without(mine, id),
  }));
  releases.get(id)?.();
  releases.delete(id);
  return true;
};

/** After a reload: takes up the syncs that are still this tab's. */
export const resumeSyncs = async () => {
  const { started, mine } = getState();
  await Promise.all(
    Object.keys(started)
      .filter((id) => !mine[id])
      .map(async (id) => {
        const isMine = await lock(id);
        setState((state) => {
          if (!state.started[id]) return state;
          return isMine
            ? { mine: { ...state.mine, [id]: true } }
            : { started: without(state.started, id) };
        });
      }),
  );
};
