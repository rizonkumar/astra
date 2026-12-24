import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { safeLocalStorage } from "@/features/settings/lib/safe-storage";

/** Each palette has its own commands. */
export type PaletteName = "workbench" | "agent";

/** Remembered per palette: more than show, as some can be unavailable. */
const MAX_KEPT = 12;

/** `recent` with `id` as the newest. */
export const withUsed = (recent: readonly string[], id: string) =>
  [id, ...recent.filter((other) => other !== id)].slice(0, MAX_KEPT);

type RecentCommands = Partial<Record<PaletteName, string[]>>;

/** The commands picked in the palettes, newest first (this browser only). */
const useRecentCommands = create<{ recent: RecentCommands }>()(
  persist((): { recent: RecentCommands } => ({ recent: {} }), {
    name: "flint-recent-commands",
    storage: createJSONStorage(() => safeLocalStorage()),
  }),
);

/** As they are now: an open palette keeps its order while it closes. */
export const getRecentCommands = (palette: PaletteName): readonly string[] => {
  const ids: unknown = useRecentCommands.getState().recent[palette];
  return Array.isArray(ids) ? ids : [];
};

export const rememberCommand = (palette: PaletteName, id: string) => {
  // Another tab may have saved some since this one read them.
  void useRecentCommands.persist.rehydrate();
  useRecentCommands.setState(({ recent }) => ({
    recent: { ...recent, [palette]: withUsed(getRecentCommands(palette), id) },
  }));
};
