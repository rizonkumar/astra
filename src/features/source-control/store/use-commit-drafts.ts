import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { safeStorage } from "@/features/settings/lib/safe-storage";

export interface CommitDraft {
  message: string;
  /** The message was written by AI and not edited since. */
  aiWritten: boolean;
  /** The message of the push under way, to give back if it fails. */
  sent: string | null;
}

interface CommitDraftStore {
  drafts: Record<string, CommitDraft>;
  write: (projectId: string, message: string, aiWritten?: boolean) => void;
  /** Empties the box for a push that is starting. */
  send: (projectId: string) => void;
  /** Ends that push. A failed one gives its message back to an empty box. */
  settle: (projectId: string, failed: boolean) => void;
}

const EMPTY: CommitDraft = { message: "", aiWritten: false, sent: null };

/** Projects without a message aren't kept. */
const put = (
  drafts: Record<string, CommitDraft>,
  projectId: string,
  draft: CommitDraft,
) => {
  const next = { ...drafts, [projectId]: draft };
  if (!draft.message && draft.sent === null) delete next[projectId];
  return { drafts: next };
};

/**
 * The commit message as typed, per project. It outlives the panel, which goes
 * away with the layout, and a reload, but not the tab.
 */
export const useCommitDrafts = create<CommitDraftStore>()(
  persist(
    (set) => ({
      drafts: {},
      write: (projectId, message, aiWritten = false) =>
        set(({ drafts }) =>
          put(drafts, projectId, {
            ...(drafts[projectId] ?? EMPTY),
            message,
            aiWritten,
          }),
        ),
      send: (projectId) =>
        set(({ drafts }) =>
          put(drafts, projectId, {
            ...EMPTY,
            sent: drafts[projectId]?.message ?? null,
          }),
        ),
      settle: (projectId, failed) =>
        set((state) => {
          const draft = state.drafts[projectId];
          if (!draft || draft.sent === null) return state;
          return put(state.drafts, projectId, {
            ...draft,
            message: draft.message || (failed ? draft.sent : ""),
            sent: null,
          });
        }),
    }),
    {
      name: "flint-commit-drafts",
      storage: createJSONStorage(() => safeStorage(() => sessionStorage)),
      partialize: ({ drafts }) => ({ drafts }),
    },
  ),
);

export const useCommitDraft = (projectId: string) =>
  useCommitDrafts(({ drafts }) => drafts[projectId] ?? EMPTY);
