/**
 * Saves drafts shortly after typing stops instead of on every key. Several
 * tabs share the saved drafts, so a late write puts in only what this tab
 * changed and leaves what another one saved meanwhile.
 */
import type { PersistStorage, StateStorage } from "zustand/middleware";

import { keepNewest, MAX_DRAFTS, type OwnedDrafts } from "./drafts";

/** Typing has stopped for this long. */
export const SAVE_AFTER_MS = 400;
/** Someone who never stops is saved this often. */
export const SAVE_AT_LEAST_MS = 2_000;

const NONE: OwnedDrafts = { owner: null, drafts: {} };

/**
 * `saved` with the drafts this tab changed since `seen`, the ones it last
 * read or wrote. When the account changed, whoever changed it is right.
 */
export const mergeChanges = (
  saved: OwnedDrafts,
  seen: OwnedDrafts,
  mine: OwnedDrafts,
): OwnedDrafts => {
  if (saved.owner !== mine.owner) {
    return saved.owner === seen.owner ? mine : saved;
  }
  const drafts = { ...saved.drafts };
  const keys = [...Object.keys(seen.drafts), ...Object.keys(mine.drafts)];
  for (const key of keys) {
    const draft = mine.drafts[key];
    if (draft === seen.drafts[key]) continue;
    if (draft) drafts[key] = draft;
    else delete drafts[key];
  }
  return { owner: mine.owner, drafts: keepNewest(drafts, MAX_DRAFTS) };
};

/** `flush` writes what is waiting right away; without any it does nothing. */
export const createDraftStorage = <S extends OwnedDrafts>(
  storage: Pick<StateStorage<void>, "setItem" | "removeItem"> & {
    getItem: (name: string) => string | null;
  },
): PersistStorage<S> & { flush: () => void } => {
  /** As this tab last read or wrote them; unchanged drafts are the same objects. */
  let seen = NONE;
  let waiting: {
    name: string;
    state: OwnedDrafts;
    version?: number;
    since: number;
  } | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const read = (name: string) => {
    try {
      const text = storage.getItem(name);
      return text
        ? (JSON.parse(text) as { state: OwnedDrafts; version?: number })
        : null;
    } catch (error) {
      console.warn("[drafts] couldn't read the saved drafts", error);
      return null;
    }
  };

  const flush = () => {
    clearTimeout(timer);
    if (!waiting) return;
    const { name, state, version } = waiting;
    waiting = null;
    const saved = read(name);
    const merged = saved ? mergeChanges(saved.state, seen, state) : state;
    seen = state;
    storage.setItem(
      name,
      JSON.stringify({
        state: { owner: merged.owner, drafts: merged.drafts },
        version,
      }),
    );
  };

  return {
    getItem: (name) => {
      const saved = read(name);
      const before = seen;
      seen = saved?.state ?? NONE;
      if (!waiting) return saved as { state: S; version?: number } | null;
      // Read while something waits: what was typed stays, and still waits.
      const state = saved
        ? mergeChanges(saved.state, before, waiting.state)
        : waiting.state;
      waiting = { ...waiting, state };
      return { state, version: waiting.version } as {
        state: S;
        version?: number;
      };
    },
    setItem: (name, { state, version }) => {
      const since = waiting?.since ?? Date.now();
      const { owner, drafts } = state;
      waiting = { name, state: { owner, drafts }, version, since };
      clearTimeout(timer);
      const left = since + SAVE_AT_LEAST_MS - Date.now();
      timer = setTimeout(flush, Math.max(0, Math.min(SAVE_AFTER_MS, left)));
    },
    removeItem: (name) => {
      clearTimeout(timer);
      waiting = null;
      seen = NONE;
      storage.removeItem(name);
    },
    flush,
  };
};
