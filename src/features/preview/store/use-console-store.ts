import { create } from "zustand";

import type { ConsoleLevel } from "../lib/preview-messages";

export interface ConsoleEntry {
  id: number;
  level: ConsoleLevel;
  text: string;
  /** How many times in a row it was printed. */
  count: number;
}

/** Older entries are dropped, so a chatty app can't fill the tab's memory. */
export const MAX_CONSOLE_ENTRIES = 500;

interface ConsoleStore {
  entries: ConsoleEntry[];
  append: (items: { level: ConsoleLevel; text: string }[]) => void;
  clear: () => void;
}

let nextId = 1;

/** Adds messages, folding repeats of the last one into a count. */
export const appendEntries = (
  entries: ConsoleEntry[],
  items: { level: ConsoleLevel; text: string }[],
) => {
  const next = [...entries];
  for (const { level, text } of items) {
    const last = next.at(-1);
    if (last && last.level === level && last.text === text) {
      next[next.length - 1] = { ...last, count: last.count + 1 };
    } else {
      next.push({ id: nextId++, level, text, count: 1 });
    }
  }
  return next.slice(-MAX_CONSOLE_ENTRIES);
};

export type ConsoleFilter = "all" | "warnings" | "errors";

export const filterEntries = (
  entries: ConsoleEntry[],
  filter: ConsoleFilter,
) =>
  filter === "all"
    ? entries
    : entries.filter(
        ({ level }) =>
          level === "error" || (filter === "warnings" && level === "warn"),
      );

/** The previewed app's console. One preview runs per page, so one list. */
export const useConsoleStore = create<ConsoleStore>((set) => ({
  entries: [],
  append: (items) =>
    set((state) => ({ entries: appendEntries(state.entries, items) })),
  clear: () => set({ entries: [] }),
}));

/** Errors in the console, for the tab's badge. */
export const useConsoleErrorCount = () =>
  useConsoleStore(
    (store) => store.entries.filter((entry) => entry.level === "error").length,
  );
