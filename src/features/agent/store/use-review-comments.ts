import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { followOtherTabs } from "@/features/settings/lib/follow-tabs";

import type { Id } from "../../../../convex/_generated/dataModel";
import { cutText } from "../../../../convex/lib/text";
import {
  MAX_COMMENT_CHARS,
  MAX_REVIEW_COMMENTS,
  type ReviewComment,
} from "../lib/review-comments";

/** Threads whose unsent comments are kept; the oldest go first. */
const MAX_THREADS = 30;

const NONE: ReviewComment[] = [];

interface ReviewCommentsStore {
  /** Comments not sent yet, per thread. Kept across reloads. */
  threads: Record<string, ReviewComment[]>;
  save: (
    threadId: Id<"conversations">,
    comment: Omit<ReviewComment, "id"> & { id?: string },
  ) => void;
  remove: (threadId: Id<"conversations">, id: string) => void;
  /** Drops exactly these, so one added while they were sent stays. */
  removeAll: (threadId: Id<"conversations">, ids: string[]) => void;
}

export const useReviewComments = create<ReviewCommentsStore>()(
  persist(
    (set, get) => ({
      threads: {},
      save: (threadId, comment) =>
        set(({ threads }) => {
          const { [threadId]: current = NONE, ...others } = threads;
          const saved: ReviewComment = {
            ...comment,
            id: comment.id ?? crypto.randomUUID(),
            text: cutText(comment.text.trim(), 0, MAX_COMMENT_CHARS),
          };
          const known = current.some((item) => item.id === saved.id);
          if (!known && current.length >= MAX_REVIEW_COMMENTS) return {};
          return {
            threads: {
              ...Object.fromEntries(
                Object.entries(others).slice(-(MAX_THREADS - 1)),
              ),
              [threadId]: known
                ? current.map((item) => (item.id === saved.id ? saved : item))
                : [...current, saved],
            },
          };
        }),
      remove: (threadId, id) => get().removeAll(threadId, [id]),
      removeAll: (threadId, ids) =>
        set(({ threads }) => {
          const { [threadId]: current = NONE, ...others } = threads;
          const left = current.filter((item) => !ids.includes(item.id));
          return {
            threads: left.length > 0 ? { ...others, [threadId]: left } : others,
          };
        }),
    }),
    {
      name: "flint-review-comments",
      storage: createJSONStorage(() => localStorage),
      skipHydration: true,
    },
  ),
);

followOtherTabs(useReviewComments);

/** A thread's unsent comments. */
export const useThreadComments = (
  threadId: Id<"conversations"> | null | undefined,
) =>
  useReviewComments((store) =>
    threadId ? (store.threads[threadId] ?? NONE) : NONE,
  );
