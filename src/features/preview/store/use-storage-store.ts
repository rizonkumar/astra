import { create } from "zustand";

import type { StorageArea, StorageChange, StoredAreas } from "../lib/page-data";
import type { PreviewMessage } from "../lib/preview-messages";

type Changed = Extract<PreviewMessage, { type: "storage-changed" }>;
/** Without a key: everything in the area. */
type WantedChange =
  StorageChange | { area: StorageArea; key: null; value: null };
type ToPage =
  | { type: "storage-watch"; on: boolean }
  | { type: "storage-change"; id: number; changes: WantedChange[] };

/** A page that reloads or hangs never answers. */
const TIMEOUT_MS = 5_000;

interface StorageStore {
  /** Null until the page has told. */
  areas: StoredAreas | null;
  /** Reaches the page on show; null while no app runs. */
  send: ((message: ToPage) => void) | null;
  /** Called by the preview's frame; returns how to disconnect. */
  connect: (send: (message: ToPage) => void) => () => void;
  /** Keeps `areas` current until the returned function is called. */
  watch: () => () => void;
  /** The app went to another page or reloaded, which has to be asked again. */
  pageLoaded: () => void;
  receive: (areas: StoredAreas) => void;
  /** Resolves to what was there before; rejects when something didn't take. */
  change: (changes: WantedChange[]) => Promise<StorageChange[]>;
  changed: (message: Changed) => void;
}

let nextId = 1;
const waiting = new Map<number, (message: Changed | null) => void>();
const stopWaiting = () => {
  for (const settle of [...waiting.values()]) settle(null);
};
let watchers = 0;

/** What the previewed app keeps in the browser, while somebody looks. */
export const useStorageStore = create<StorageStore>((set, get) => ({
  areas: null,
  send: null,
  connect: (send) => {
    set({ send, areas: null });
    if (watchers > 0) send({ type: "storage-watch", on: true });
    return () => {
      if (get().send !== send) return;
      set({ send: null, areas: null });
      stopWaiting();
    };
  },
  watch: () => {
    if (watchers++ === 0) get().send?.({ type: "storage-watch", on: true });
    return () => {
      if (--watchers === 0) get().send?.({ type: "storage-watch", on: false });
    };
  },
  pageLoaded: () => {
    stopWaiting();
    if (watchers > 0) get().send?.({ type: "storage-watch", on: true });
  },
  receive: (areas) => set({ areas }),
  change: async (changes) => {
    const { send } = get();
    if (!send) throw new Error("The preview isn't running.");
    const id = nextId++;
    const answer = await new Promise<Changed | null>((resolve) => {
      const timer = setTimeout(() => settle(null), TIMEOUT_MS);
      const settle = (message: Changed | null) => {
        clearTimeout(timer);
        waiting.delete(id);
        resolve(message);
      };
      waiting.set(id, settle);
      send({ type: "storage-change", id, changes });
    });
    if (!answer) throw new Error("The page didn't answer. Try again.");
    if (answer.failed) {
      // Part of it may have worked: put that back, so it is all or nothing.
      if (answer.before.length > 0) {
        send({ type: "storage-change", id: nextId++, changes: answer.before });
      }
      throw new Error(answer.failed);
    }
    return answer.before;
  },
  changed: (message) => waiting.get(message.id)?.(message),
}));
