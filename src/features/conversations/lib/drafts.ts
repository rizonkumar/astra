/** Unsent messages, one per thread. Pure; the store is `use-draft-store.ts`. */
import { ATTACHMENT_SEND_TTL_MS } from "../../../../convex/lib/attachments";
import type { ContextSnippet, MessageAttachment } from "../types";

/** A file already uploaded; only this reference is saved, never its bytes. */
export type DraftAttachment = MessageAttachment & { uploadedAt: number };

export interface ThreadDraft {
  text: string;
  paths: string[];
  snippets: ContextSnippet[];
  attachments: DraftAttachment[];
  updatedAt: number;
}

export const EMPTY_DRAFT: ThreadDraft = {
  text: "",
  paths: [],
  snippets: [],
  attachments: [],
  updatedAt: 0,
};

/** Drafts kept; the longest untouched go first. */
export const MAX_DRAFTS = 50;

/** A thread's own draft, or the project's new-thread one. */
export const draftKey = (projectId: string, threadId: string | null) =>
  threadId ?? `new:${projectId}`;

export const isEmptyDraft = (draft: ThreadDraft) =>
  !draft.text &&
  draft.paths.length === 0 &&
  draft.snippets.length === 0 &&
  draft.attachments.length === 0;

/** Whether there is something to send; spaces alone don't count. */
export const hasDraft = (draft: ThreadDraft | undefined) =>
  draft !== undefined && !isEmptyDraft({ ...draft, text: draft.text.trim() });

/** `drafts` with one changed; an emptied one is dropped, the oldest trimmed. */
export const putDraft = (
  drafts: Record<string, ThreadDraft>,
  key: string,
  draft: ThreadDraft,
  max = MAX_DRAFTS,
): Record<string, ThreadDraft> => {
  const next = { ...drafts };
  if (isEmptyDraft(draft)) delete next[key];
  else next[key] = draft;
  return keepNewest(next, max);
};

export const keepNewest = (
  drafts: Record<string, ThreadDraft>,
  count: number,
) => {
  const entries = Object.entries(drafts);
  if (entries.length <= count) return drafts;
  return Object.fromEntries(
    entries.sort(([, a], [, b]) => b.updatedAt - a.updatedAt).slice(0, count),
  );
};

/** Joins a draft typed elsewhere onto the one already there. */
export const mergeDrafts = (
  into: ThreadDraft,
  from: ThreadDraft,
): ThreadDraft => ({
  text: [into.text, from.text].filter(Boolean).join("\n\n"),
  paths: [...new Set([...into.paths, ...from.paths])],
  snippets: [...into.snippets, ...from.snippets],
  attachments: [...into.attachments, ...from.attachments],
  updatedAt: Math.max(into.updatedAt, from.updatedAt),
});

/** Uploads under way for draft `from`, now going into `to`. */
export const retargetUploads = <T extends { draft: string }>(
  uploads: T[],
  from: string,
  to: string,
): T[] =>
  uploads.map((upload) =>
    upload.draft === from ? { ...upload, draft: to } : upload,
  );

/** Whose drafts are saved in this browser, and the drafts. */
export interface OwnedDrafts {
  owner: string | null;
  drafts: Record<string, ThreadDraft>;
}

/**
 * The drafts as `userId` may see them: none once signed out (`null`) or when
 * they were someone else's. Ones saved before they had an owner are kept.
 */
export const draftsFor = (
  { owner, drafts }: OwnedDrafts,
  userId: string | null,
): OwnedDrafts => ({
  owner: userId,
  drafts: userId !== null && (owner ?? userId) === userId ? drafts : {},
});

/** Files still recent enough to send. */
export const sendableAttachments = (
  attachments: DraftAttachment[],
  now: number,
) => attachments.filter((a) => now - a.uploadedAt < ATTACHMENT_SEND_TTL_MS);

/**
 * `storage`, but when it is full the oldest drafts are let go until the write
 * fits; a write that never does is skipped rather than thrown.
 */
export const quotaSafeStorage = (
  storage: () => Pick<Storage, "getItem" | "setItem" | "removeItem">,
) => ({
  getItem: (name: string) => storage().getItem(name),
  removeItem: (name: string) => storage().removeItem(name),
  setItem: (name: string, value: string) => {
    let next = value;
    for (;;) {
      try {
        storage().setItem(name, next);
        return;
      } catch {
        const saved = JSON.parse(next) as {
          state: { drafts: Record<string, ThreadDraft> };
        };
        const count = Object.keys(saved.state.drafts).length;
        if (count === 0) return;
        saved.state.drafts = keepNewest(saved.state.drafts, count - 1);
        next = JSON.stringify(saved);
      }
    }
  },
});
