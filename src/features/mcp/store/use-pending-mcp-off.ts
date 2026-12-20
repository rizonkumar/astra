import { create } from "zustand";

import type { Id } from "../../../../convex/_generated/dataModel";

/**
 * MCP servers switched off in the composer before its thread exists, per
 * project. The thread is created with them already off, so its first run
 * never loads them.
 */
export const usePendingMcpOff = create<{
  off: Record<string, Id<"mcpServers">[]>;
  set: (projectId: string, off: Id<"mcpServers">[]) => void;
  /** Returns the project's pending list and clears it. */
  take: (projectId: string) => Id<"mcpServers">[];
}>((set, get) => ({
  off: {},
  set: (projectId, off) =>
    set((state) => ({ off: { ...state.off, [projectId]: off } })),
  take: (projectId) => {
    const off = get().off[projectId] ?? [];
    if (off.length)
      set((state) => ({ off: { ...state.off, [projectId]: [] } }));
    return off;
  },
}));
